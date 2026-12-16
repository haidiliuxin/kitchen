import unittest
from pathlib import Path
from unittest.mock import patch

from app import TranscribeRequest, extract_source_audio, is_low_quality_transcript


class TranscriptQualityTests(unittest.TestCase):
    def test_chinese_narration_with_video_title(self):
        spoken = "先把番茄洗干净,切成小块 接着把鸡蛋打散,倒进锅中炒熟"
        self.assertFalse(is_low_quality_transcript(spoken, "zh", "番茄炒蛋教程"))

    def test_short_chinese_instruction_without_spaces(self):
        self.assertFalse(is_low_quality_transcript("把土豆切成细丝", "zh", "酸辣土豆丝"))

    def test_corruption_and_repetition_are_rejected(self):
        self.assertTrue(is_low_quality_transcript("番茄\ufffd\ufffd\ufffd\ufffd小块", "zh", "番茄炒蛋"))
        self.assertTrue(is_low_quality_transcript("哈哈哈哈哈哈哈", "zh", "番茄炒蛋"))
        self.assertTrue(is_low_quality_transcript("", "zh", "番茄炒蛋"))

    def test_failed_direct_stream_retries_using_video_page_audio(self):
        request = TranscribeRequest(url="https://example.org/video", mediaUrl="https://example.org/source.mp4")
        audio_track = Path("audio.m4a")
        extracted = Path("whisper-input.wav")
        notes = []
        with (
            patch("app.download_direct_media", side_effect=OSError("expired stream")),
            patch("app.download_audio_track", return_value=audio_track) as download,
            patch("app.extract_audio_for_whisper", return_value=extracted) as convert,
        ):
            self.assertEqual(extract_source_audio(request, Path("."), notes), extracted)
        download.assert_called_once_with(request.url, Path("."))
        convert.assert_called_once_with(audio_track, Path("."))
        self.assertTrue(notes)
