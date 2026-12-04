import base64
import hashlib
import unittest
from unittest.mock import patch

import cargo_notice_upstream as review


def blob(data):
    return hashlib.sha1(f"blob {len(data)}\0".encode() + data).hexdigest()


class UpstreamReviewTests(unittest.TestCase):
    def setUp(self):
        review.read_tree.cache_clear()
        review.read_blob.cache_clear()
        self.package = {
            "name": "example", "version": "1.0.0", "repository": "https://github.com/acme/project",
            "original_manifest_sha256": hashlib.sha256(b"manifest").hexdigest(),
            "original_manifest_lf_sha256": hashlib.sha256(b"manifest").hexdigest(),
            "vcs": {"git": {"sha1": "1" * 40}, "path_in_vcs": "crates/example"},
        }
        self.tree = []
        for path, data, mode in (
            ("LICENSE", b"terms", "100644"),
            ("LICENSES/MIT.txt", b"terms", "100644"),
            ("crates/example/NOTICE", b"terms", "100644"),
            ("crates/other/LICENSE", b"unrelated", "100644"),
            ("crates/example/NOTICE.link", b"elsewhere", "120000"),
            ("crates/example/Cargo.toml", b"manifest", "100644"),
        ):
            self.tree.append({"path": path, "mode": mode, "type": "blob", "sha": blob(data)})

    def api(self, endpoint):
        if "git/trees/" in endpoint:
            return {"tree": self.tree, "truncated": False}
        for data in (b"manifest", b"terms"):
            if endpoint.endswith("/" + blob(data)):
                return {"encoding": "base64", "content": base64.b64encode(data).decode()}
        self.fail(endpoint)

    def test_package_manifest_and_applicable_notice_directories(self):
        with patch.object(review, "github_json", side_effect=self.api) as api:
            result = review.upstream_review([self.package])
        row = result["packages"]["example 1.0.0"]
        self.assertEqual(row["status"], "candidates_found")
        self.assertEqual(row["paths"], ["LICENSE", "LICENSES/MIT.txt", "crates/example/NOTICE"])
        notice = result["sources"][row["source"]]["LICENSE"]
        self.assertEqual(notice["sha256"], hashlib.sha256(b"terms").hexdigest())
        self.assertEqual(api.call_count, 3)

    def test_missing_or_dirty_provenance_never_queries_a_default_branch(self):
        with patch.object(review, "github_json") as api:
            for update, status in [
                ({"vcs": {}}, "missing_revision"),
                ({"repository": None}, "missing_github_repository"),
                ({"vcs": {"git": {"sha1": "1" * 40, "dirty": True}}}, "dirty_checkout"),
                ({"vcs": {**self.package["vcs"], "path_in_vcs": "../other"}}, "invalid_crate_path"),
            ]:
                with self.subTest(status=status):
                    self.assertEqual(review.inspect_package(self.package | update, {}), {"status": status})
            api.assert_not_called()

    def test_manifest_mismatch_excludes_candidates(self):
        with patch.object(review, "github_json", side_effect=self.api):
            package = self.package | {"original_manifest_sha256": "0" * 64,
                                      "original_manifest_lf_sha256": "0" * 64}
            self.assertEqual(review.inspect_package(package, {}), {"status": "original_manifest_mismatch"})

    def test_manifest_with_windows_line_endings(self):
        with patch.object(review, "read_tree", return_value={p["path"]: p for p in self.tree}), \
                patch.object(review, "read_blob", return_value=b"one\ntwo\n"):
            package = self.package | {
                "original_manifest_sha256": hashlib.sha256(b"one\r\ntwo\r\n").hexdigest(),
                "original_manifest_lf_sha256": hashlib.sha256(b"one\ntwo\n").hexdigest(),
            }
            self.assertEqual(review.inspect_package(package, {})["manifest_comparison"], "normalized_crlf")

    def test_truncated_tree_and_inconsistent_blob_fail(self):
        with patch.object(review, "github_json", return_value={"truncated": True}):
            with self.assertRaisesRegex(ValueError, "Incomplete Git tree"):
                review.inspect_package(self.package, {})
        with patch.object(review, "github_json", return_value={"encoding": "base64", "content": "YQ=="}):
            with self.assertRaisesRegex(ValueError, "differs from tree"):
                review.read_blob("acme/project", blob(b"b"))
