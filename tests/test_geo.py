import pathlib
import sys
import unittest
from decimal import Decimal
import json

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / 'backend'))
from domain import validate_report, public_report, Problem

def valid(**changes):
    return dict(animalType='Puppy', need='cold', location='Public market', condition='A puppy was observed shivering near a public place.', consent=True, **changes)

class GeoTests(unittest.TestCase):
    def test_optional_coordinates(self):
        self.assertNotIn('latitude', validate_report(valid()))

    def test_decimal_roundtrip(self):
        item = validate_report(valid(latitude=19.12345672, longitude=73.1234567, pinConsent=True))
        self.assertEqual(item['latitude'], Decimal('19.123457'))
        self.assertEqual(item['longitude'], Decimal('73.123457'))
        output = json.loads(json.dumps(public_report(item)))
        self.assertEqual(output['latitude'], 19.123457)
        self.assertEqual(output['longitude'], 73.123457)

    def test_bad_pins(self):
        for changes in [
            {'latitude': 19, 'longitude': 73},
            {'latitude': 19, 'pinConsent': True},
            {'latitude': 91, 'longitude': 73, 'pinConsent': True},
            {'latitude': -19, 'longitude': -181, 'pinConsent': True},
            {'latitude': True, 'longitude': 73, 'pinConsent': True},
            {'latitude': '19', 'longitude': 73, 'pinConsent': True},
            {'latitude': float('nan'), 'longitude': 73, 'pinConsent': True},
            {'latitude': 10**400, 'longitude': 73, 'pinConsent': True},
        ]:
            with self.subTest(changes=changes), self.assertRaises(Problem):
                validate_report(valid(**changes))

    def test_no_identity_leak(self):
        output = public_report({'id':'1','claimedBy':'private','latitude':Decimal('0'),'longitude':Decimal('0')})
        self.assertEqual(output, {'id':'1','latitude':0.0,'longitude':0.0})

if __name__=='__main__': unittest.main()
