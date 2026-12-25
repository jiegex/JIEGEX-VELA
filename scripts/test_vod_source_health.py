import unittest
from unittest.mock import patch

from scripts import build_vod_sources as health


class SourceHealthStagesTest(unittest.TestCase):
    site = {"name": "Sample CMS", "api": "https://example.invalid/api.php/provide/vod"}

    def test_private_hosts_and_local_redirects_are_rejected(self):
        self.assertFalse(health.is_safe_public_api_url("http://127.0.0.1/api.php/provide/vod"))
        self.assertFalse(health.is_safe_public_api_url("http://192.168.1.2/api.php/provide/vod"))
        self.assertFalse(health.is_safe_public_api_url("http://localhost/api.php/provide/vod"))
        self.assertFalse(health.is_safe_public_api_url("https://[::1]/api.php/provide/vod"))
        self.assertTrue(health.is_safe_public_api_url("https://media.example.org/api.php/provide/vod"))
        handler = health.SafePublicRedirectHandler()
        with self.assertRaises(Exception):
            handler.redirect_request(None, None, 302, "Found", {}, "http://127.0.0.1/metadata")

    @patch.object(health, "probe_media_url", return_value={"verified": True, "httpStatus": 206})
    @patch.object(health, "fetch")
    def test_byte_range_probe_is_not_misreported_as_real_playback(self, fetch, media):
        fetch.side_effect = [
            (200, "application/json", {"list": [{"vod_id": "42"}], "class": [{"type_id": 1, "type_name": "电影"}]}, 10),
            (200, "application/json", {"list": [{"vod_name": "Sample", "vod_play_url": "线路$https://media.invalid/a.m3u8"}]}, 12),
        ]
        result, _ = health.probe_cms_site(self.site)
        self.assertEqual(result["configStatus"], "reachable")
        self.assertEqual(result["categoryStatus"], "readable")
        self.assertEqual(result["categoryCount"], 1)
        self.assertEqual(result["detailStatus"], "readable")
        self.assertEqual(result["playbackUrlStatus"], "present")
        self.assertEqual(result["samplePlaybackStatus"], "not-tested")
        self.assertEqual(result["mediaSampleStatus"], "byte-range-readable")
        self.assertEqual(result["firstFrameStatus"], "not-tested")
        self.assertEqual(result["verificationStatus"], "media-sample-readable")
        self.assertEqual(result["grade"], "B")
        self.assertEqual(result["samplePlaybackChecks"][0]["grade"], "B")
        media.assert_called_once()

    @patch.object(health, "fetch", return_value=(0, "", None, 5))
    def test_unreachable_interface_remains_a_candidate_not_a_dead_playable_count(self, _fetch):
        result, _ = health.probe_cms_site(self.site)
        self.assertEqual(result["configStatus"], "unreachable")
        self.assertEqual(result["samplePlaybackStatus"], "not-tested")
        self.assertEqual(result["verificationStatus"], "list-unavailable-or-invalid")
        self.assertEqual(result["grade"], "C", "a single timeout is not enough to permanently delete a source")

    @patch.object(health, "fetch", return_value=(200, "application/json", {"list": []}, 5))
    def test_reachable_but_empty_list_is_not_playable(self, _fetch):
        result, _ = health.probe_cms_site(self.site)
        self.assertEqual(result["configStatus"], "reachable")
        self.assertEqual(result["samplePlaybackStatus"], "not-tested")
        self.assertEqual(result["verificationStatus"], "list-empty")

    @patch.object(health, "fetch")
    def test_detail_failure_is_kept_as_unverified_candidate(self, fetch):
        fetch.side_effect = [
            (200, "application/json", {"list": [{"vod_id": "42"}]}, 5),
            (403, "text/html", None, 7),
        ]
        result, _ = health.probe_cms_site(self.site)
        self.assertEqual(result["verificationStatus"], "detail-unavailable-or-invalid")
        self.assertEqual(result["detailStatus"], "unavailable")
        self.assertEqual(result["samplePlaybackStatus"], "not-tested")

    @patch.object(health, "probe_media_url", return_value={"verified": False, "httpStatus": 403})
    @patch.object(health, "fetch")
    def test_media_failure_never_promotes_candidate(self, fetch, _media):
        fetch.side_effect = [
            (200, "application/json", {"list": [{"vod_id": "42"}]}, 5),
            (200, "application/json", {"list": [{"vod_name": "Sample", "vod_play_url": "线路$https://media.invalid/a.m3u8"}]}, 7),
        ]
        result, _ = health.probe_cms_site(self.site)
        self.assertEqual(result["verificationStatus"], "media-sample-not-readable")
        self.assertEqual(result["playbackUrlStatus"], "present")
        self.assertEqual(result["samplePlaybackStatus"], "not-tested")
        self.assertEqual(result["grade"], "C")

    def test_A_requires_a_real_first_frame_not_byte_range(self):
        self.assertEqual(health.source_grade({"firstFrameStatus": "verified", "samplePlaybackStatus": "first-frame-verified"} )[0], "A")
        self.assertEqual(health.source_grade({"mediaSampleStatus": "byte-range-readable"})[0], "B")

    def test_D_requires_an_explicit_not_found_response(self):
        self.assertEqual(health.source_grade({"configStatus": "unreachable", "httpStatus": 404})[0], "D")
        self.assertEqual(health.source_grade({"configStatus": "unreachable", "httpStatus": 403})[0], "C")
        self.assertEqual(health.source_grade({"configStatus": "unreachable", "httpStatus": 0})[0], "C")


if __name__ == "__main__":
    unittest.main()
