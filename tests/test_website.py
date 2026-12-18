import base64
import importlib.util
import json
import os
from pathlib import Path
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('website_handler', Path(__file__).resolve().parents[1]/'website/handler.py')
web = importlib.util.module_from_spec(spec)
spec.loader.exec_module(web)

class WebsiteTests(unittest.TestCase):
    def get(self, path, method='GET'):
        return web.handler({'rawPath':path,'requestContext':{'http':{'method':method}}},None)
    def test_assets(self):
        for path in web.FILES:
            with self.subTest(path=path):
                r = self.get(path)
                self.assertEqual(r['statusCode'],200)
                self.assertTrue(r['body'])
                if r['headers']['Content-Type'].startswith('image/'):
                    self.assertTrue(base64.b64decode(r['body']))
                self.assertEqual(r['headers']['Referrer-Policy'],'strict-origin-when-cross-origin')
    def test_config(self):
        env={'API_BASE':'https://api.example.com','AUTH_DOMAIN':'https://auth.example.com','CLIENT_ID':'client','WEBSITE_URL':'https://site.example.com/'}
        with patch.dict(os.environ,env):
            r=self.get('/config.js')
        self.assertEqual(r['statusCode'],200)
        cfg=json.loads(r['body'].removeprefix('window.ALAAV_CONFIG = ').removesuffix(';'))
        self.assertEqual(cfg['redirectUri'],env['WEBSITE_URL'])
    def test_request_restrictions(self):
        self.assertEqual(self.get('/../handler.py')['statusCode'],404)
        self.assertEqual(self.get('/config.js','POST')['statusCode'],405)
        self.assertEqual(self.get('/favicon.ico')['statusCode'],204)

if __name__=='__main__': unittest.main()
