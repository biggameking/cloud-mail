from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from asset_recipe import plan


class AssetRecipeTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name).resolve()

    def test_invalid_ids_cannot_inject_code_or_escape_output(self):
        for asset_id in ("../outside", "name'\nimport os", "/absolute", "a/b"):
            with self.assertRaises(ValueError):
                plan(self.root, asset_id, 1, [1, 1, 1])

    def test_invalid_geometry_rejected_before_dispatch(self):
        for dimensions in ([True, 1, 1], [float("nan"), 1, 1], [1, 0, 1], [1, 1]):
            with self.assertRaises(ValueError):
                plan(self.root, "prop", 1, dimensions)

    def test_existing_deliverables_are_not_overwritten(self):
        artifact = self.root / "prop-r1.blend"
        artifact.write_bytes(b"preexisting work")
        with self.assertRaisesRegex(ValueError, "artifact-already-exists"):
            plan(self.root, "prop", 1, [1, 1, 1])
        self.assertEqual(artifact.read_bytes(), b"preexisting work")

    def test_plan_is_non_mutating_and_revision_preserves_old_paths(self):
        first = plan(self.root, "prop", 1, [1, 1, 1])
        second = plan(self.root, "prop", 2, [1.5, .75, 1.25])
        self.assertNotEqual(first["source"], second["source"])
        self.assertNotEqual(first["export"], second["export"])
        self.assertEqual(list(self.root.iterdir()), [])
        compile(first["arguments"]["code"], "recipe", "exec")
        compile(second["arguments"]["code"], "recipe", "exec")
        self.assertIn('obj.get("devrules_revision") != 1', second["arguments"]["code"])


if __name__ == "__main__":
    unittest.main()
