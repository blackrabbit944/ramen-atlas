import importlib.util
import unittest
from pathlib import Path

path = Path(__file__).resolve().parents[1] / 'scripts/collect-youtube-metadata.py'
spec = importlib.util.spec_from_file_location('youtube_metadata', path)
collector = importlib.util.module_from_spec(spec)
spec.loader.exec_module(collector)


class LanguageEvidenceTests(unittest.TestCase):
    def test_explicit_spoken_language(self):
        for title in ['東京拉麵｜廣東話', '東京美食｜廣東話食評', '東京拉面【普通话】']:
            result = collector.resolve_language({'language': '', 'title': title})
            self.assertEqual(result['language'], 'zh')
            self.assertIn('explicitly', result['language_basis'])

    def test_subtitles_and_translated_titles_are_not_audio_evidence(self):
        for title in ['東京拉麵｜中文字幕', '東京拉麵｜廣東話字幕', '東京拉面很好吃', 'Tokyo ramen review']:
            self.assertEqual(collector.resolve_language({'language': '', 'title': title})['language'], '')

    def test_original_audio_evidence_is_never_overridden(self):
        value = {'language': 'ja', 'title': '東京拉麵｜廣東話'}
        self.assertEqual(collector.resolve_language(value), value)

    def test_manual_captions_need_reviewed_series_and_matching_language(self):
        value = {'language': '', 'title': '【日本拉麵食評】創作麺工房 鳴龍',
                 'channel_id': 'UChjnN_zSXsSYiK_7_GY9ZiA', 'manual_caption_languages': ['zh-HK']}
        self.assertEqual(collector.resolve_language(value)['language'], 'zh')
        self.assertEqual(collector.resolve_language({**value, 'channel_id': 'unreviewed'})['language'], '')
        self.assertEqual(collector.resolve_language({**value, 'manual_caption_languages': ['ja']})['language'], '')
        self.assertEqual(collector.resolve_language({**value, 'title': 'Unreviewed series'})['language'], '')

    def test_editorial_review_is_bound_to_video_creator_and_title(self):
        from unittest.mock import patch
        value = {'video_id': 'example_id1', 'language': '', 'channel_id': 'reviewed-creator', 'title': 'Original review'}
        review = {'example_id1': {'language': 'zh', 'channel_id': 'reviewed-creator',
                                 'title': 'Original review', 'evidence': 'Editorial inference, not ASR'}}
        with patch.object(collector, 'EDITORIAL', review):
            self.assertEqual(collector.resolve_language(value)['language'], 'zh')
            for change in [{'video_id': 'other_id'}, {'channel_id': 'other'}, {'title': 'Translated title'}]:
                self.assertEqual(collector.resolve_language({**value, **change})['language'], '')
            self.assertEqual(collector.resolve_language({**value, 'language': 'ja'})['language'], 'ja')


if __name__ == '__main__':
    unittest.main()
