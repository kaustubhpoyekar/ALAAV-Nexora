import pathlib
import sys
import unittest
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/'backend'))
from domain import priority, validate_report, summary, next_status, public_report, Problem

def valid(**changes):
    value={'animalType':'Puppy','need':'cold','location':'Kalwa market','condition':'A puppy is visibly shivering in the cold.','consent':True}
    return {**value,**changes}

class RescueTests(unittest.TestCase):
    def test_priority_rules(self):
        self.assertEqual(priority('Dog','danger'),'urgent')
        self.assertEqual(priority('Cat','injured'),'urgent')
        self.assertEqual(priority('Puppy','shelter'),'high')
        self.assertEqual(priority('Dog','cold'),'high')
        self.assertEqual(priority('Cat','food'),'standard')
    def test_server_recomputes_priority(self):
        self.assertEqual(validate_report(valid(priority='standard'))['priority'],'high')
    def test_validation(self):
        for body in [None,[],valid(consent=False),valid(animalType=[]),valid(need={}),valid(location=' '),valid(condition='short'),valid(condition='x'*601),valid(uploadToken='bad'),valid(condition='Contact 9876543210 to assist'),valid(location='person@example.com')]:
            with self.subTest(body=body), self.assertRaises(Problem): validate_report(body)
    def test_summary(self):
        self.assertIn('Cold exposure',summary(validate_report(valid())))
    def test_owner_and_transitions(self):
        self.assertEqual(next_status({'status':'open'},'claimed','v1'),'claimed')
        item={'status':'claimed','claimedBy':'v1'}
        self.assertEqual(next_status(item,'resolved','v1'),'resolved')
        self.assertEqual(next_status(item,'open','v1'),'open')
        for obj,target,sub,code in [(item,'resolved','v2',403),(item,'resolved',None,401),({'status':'resolved'},'open','v1',409),({'status':'open'},'resolved','v1',409)]:
            with self.assertRaises(Problem) as e: next_status(obj,target,sub)
            self.assertEqual(e.exception.status,code)
    def test_public_projection(self):
        data=public_report({'id':'123','claimedBy':'private','photoKey':'private','status':'claimed','expiresAt':123})
        self.assertEqual(data,{'id':'123','status':'claimed'})

if __name__=='__main__':unittest.main()
