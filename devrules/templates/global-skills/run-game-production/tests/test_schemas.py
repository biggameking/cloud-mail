from pathlib import Path
import unittest, sys
SCRIPTS=Path(__file__).resolve().parents[1]/"scripts"; sys.path.insert(0,str(SCRIPTS))
from validate_package import validate_skill

class SchemaTests(unittest.TestCase):
    def test_package_contracts(self):
        root=Path(__file__).resolve().parents[1]
        result=validate_skill(root)
        self.assertTrue(result["valid"],result["errors"])

if __name__ == "__main__": unittest.main()
