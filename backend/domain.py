"""Pure domain rules shared by the Lambda handler and local tests."""
import re
import math
from decimal import Decimal
import uuid

ANIMALS = {'Dog', 'Puppy', 'Cat', 'Cattle', 'Other'}
NEEDS = {'cold': 'Cold exposure', 'shelter': 'Needs shelter', 'food': 'Food / water',
         'injured': 'Injured / unwell', 'danger': 'Immediate danger'}
PII = re.compile(r'(?:\+?91[\s-]?)?[6-9]\d{9}|[\w.+-]+@[\w.-]+\.[a-z]{2,}', re.I)
MAX_PHOTO = 5 * 1024 * 1024

class Problem(Exception):
    def __init__(self, status, message):
        self.status, self.message = status, message
        super().__init__(message)

def priority(animal, need):
    if need in ('danger', 'injured'):
        return 'urgent'
    if need == 'cold' or (animal == 'Puppy' and need == 'shelter'):
        return 'high'
    return 'standard'

def validate_report(body):
    if not isinstance(body, dict):
        raise Problem(400, 'Expected a JSON object.')
    animal, need = body.get('animalType'), body.get('need')
    if not isinstance(animal, str) or animal not in ANIMALS or not isinstance(need, str) or need not in NEEDS:
        raise Problem(400, 'Select a supported animal type and observed need.')
    if body.get('consent') is not True:
        raise Problem(400, 'Public report consent is required.')
    fields = {'animalType': animal, 'need': need, 'priority': priority(animal, need)}
    for key, minimum, maximum in [('location', 3, 120), ('condition', 10, 600)]:
        value = body.get(key)
        if not isinstance(value, str) or not minimum <= len(value.strip()) <= maximum:
            raise Problem(400, f'{key} must contain {minimum}–{maximum} characters.')
        value = value.strip()
        if PII.search(value):
            raise Problem(400, 'Remove phone numbers and email addresses from public text.')
        fields[key] = value
    # Store both coordinates as DynamoDB-compatible Decimal numbers. Do not
    # assume a pin is current GPS or an exact animal position.
    if 'latitude' in body or 'longitude' in body:
        if body.get('pinConsent') is not True:
            raise Problem(400, 'Confirm the map pin is a public animal sighting.')
        for key, limit in (('latitude', 90), ('longitude', 180)):
            value = body.get(key)
            if type(value) not in (int, float) or not -limit <= value <= limit or not math.isfinite(value):
                raise Problem(400, 'Provide a valid latitude and longitude.')
            fields[key] = Decimal(str(round(value, 6)))
    if 'uploadToken' in body:
        value = body['uploadToken']
        try:
            if not isinstance(value, str) or str(uuid.UUID(value)) != value:
                raise ValueError()
        except (ValueError, AttributeError):
            raise Problem(400, 'Invalid photo upload token.')
        fields['uploadToken'] = value
    return fields

def summary(item):
    return f"{item['animalType']} reported at {item['location']}. Observed need: {NEEDS[item['need']]}. {item['condition']}"

def next_status(item, requested, subject):
    if not subject:
        raise Problem(401, 'Volunteer sign-in required.')
    current = item.get('status')
    if current == 'open' and requested == 'claimed':
        return 'claimed'
    if current == 'claimed' and requested in ('resolved', 'open'):
        if item.get('claimedBy') != subject:
            raise Problem(403, 'Only the claiming volunteer can update this case.')
        return requested
    raise Problem(409, 'Case status has changed or this transition is unavailable.')

def public_report(item):
    fields = ('id', 'animalType', 'need', 'priority', 'location', 'condition',
              'createdAt', 'updatedAt', 'status', 'summary', 'summarySource')
    result = {key: item[key] for key in fields if key in item}
    if 'latitude' in item and 'longitude' in item:
        result['latitude'] = float(item['latitude'])
        result['longitude'] = float(item['longitude'])
    return result
