"""Tests for haos/install.sh and haos/update_videos.sh.

Run with:
    python3 -m unittest discover -s haos/tests -v
"""

from __future__ import annotations

import http.server
import os
import shutil
import subprocess
import tempfile
import threading
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
INSTALL = REPO / "haos" / "install.sh"
JS = REPO / "dist" / "animated-background.js"
DOWNLOADER = REPO / "haos" / "update_videos.sh"

SHELL_COMMAND = (
    "  animated_background_update_video: >-\n"
    "    /bin/sh /config/animated-background-haos/update_videos.sh \"{{ video_id }}\""
)


def make_config(root: Path, yaml_text: str) -> Path:
    config = root / "config"
    config.mkdir()
    (config / "configuration.yaml").write_text(yaml_text, encoding="utf-8")
    return config


def run_install(config: Path, *args: str) -> subprocess.CompletedProcess[str]:
    env = os.environ.copy()
    for key in ("CONFIG_DIR", "HASS_URL", "HASS_TOKEN"):
        env.pop(key, None)
    return subprocess.run(
        [
            "bash",
            str(INSTALL),
            "--config",
            str(config),
            "--url",
            "http://127.0.0.1:9",
            "--no-videos",
            "--no-rest",
            "--skip-ha-check",
            "--yes",
            *args,
        ],
        capture_output=True,
        text=True,
        timeout=120,
        env=env,
    )


class InstallerTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = Path(tempfile.mkdtemp(prefix="ab-install-"))

    def tearDown(self) -> None:
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_fresh_install_creates_files_and_shell_command(self) -> None:
        config = make_config(self.tmp, "default_config:\n\nhttp:\n")
        result = run_install(config)
        self.assertEqual(result.returncode, 0, result.stderr)

        haos = config / "animated-background-haos"
        for name in (
            "update_videos.sh",
            "sources.json",
            "automation.yaml",
            "lovelace.yaml",
            "configuration-snippet.yaml",
        ):
            self.assertTrue((haos / name).is_file(), name)
        self.assertEqual(
            (config / "www" / "animated-background" / "animated-background.js").read_bytes(),
            JS.read_bytes(),
        )

        yaml_text = (config / "configuration.yaml").read_text(encoding="utf-8")
        self.assertIn("shell_command:", yaml_text)
        self.assertEqual(yaml_text.count("animated_background_update_video:"), 1)
        self.assertIn(SHELL_COMMAND, yaml_text)
        self.assertIn("/local/animated-background/animated-background.js", result.stdout)

    def test_second_run_is_idempotent(self) -> None:
        config = make_config(self.tmp, "default_config:\n")
        first = run_install(config)
        self.assertEqual(first.returncode, 0, first.stderr)
        second = run_install(config)
        self.assertEqual(second.returncode, 0, second.stderr)
        yaml_text = (config / "configuration.yaml").read_text(encoding="utf-8")
        self.assertEqual(yaml_text.count("animated_background_update_video:"), 1)
        self.assertEqual(yaml_text.count("shell_command:"), 1)

    def test_appends_to_existing_shell_command_block(self) -> None:
        config = make_config(
            self.tmp,
            "shell_command:\n  existing: /bin/true\n\nhttp:\n",
        )
        result = run_install(config)
        self.assertEqual(result.returncode, 0, result.stderr)
        yaml_text = (config / "configuration.yaml").read_text(encoding="utf-8")
        self.assertEqual(yaml_text.count("shell_command:"), 1)
        self.assertIn("existing: /bin/true", yaml_text)
        self.assertIn(SHELL_COMMAND, yaml_text)
        self.assertLess(
            yaml_text.index("animated_background_update_video:"),
            yaml_text.index("existing: /bin/true"),
        )

    def test_refuses_shell_command_include(self) -> None:
        original = "shell_command: !include shell_commands.yaml\n"
        config = make_config(self.tmp, original)
        result = run_install(config)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("!include", result.stderr)
        self.assertEqual((config / "configuration.yaml").read_text(encoding="utf-8"), original)

    def test_refuses_inline_shell_command(self) -> None:
        original = "shell_command: {existing: /bin/true}\n"
        config = make_config(self.tmp, original)
        result = run_install(config)
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual((config / "configuration.yaml").read_text(encoding="utf-8"), original)

    def test_dry_run_writes_nothing(self) -> None:
        original = "default_config:\n"
        config = make_config(self.tmp, original)
        result = run_install(config, "--dry-run")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual((config / "configuration.yaml").read_text(encoding="utf-8"), original)
        self.assertFalse((config / "animated-background-haos").exists())
        self.assertFalse((config / "www" / "animated-background").exists())

    def test_no_js_skips_frontend(self) -> None:
        config = make_config(self.tmp, "default_config:\n")
        result = run_install(config, "--no-js")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertFalse((config / "www" / "animated-background" / "animated-background.js").exists())
        self.assertTrue((config / "animated-background-haos" / "update_videos.sh").exists())


class _VideoHandler(http.server.BaseHTTPRequestHandler):
    payload = b"\x00\x00\x00\x18ftypisom" + b"\x00" * 40
    content_type = "video/mp4"

    def do_GET(self) -> None:  # noqa: N802 - BaseHTTPRequestHandler API
        if not self.path.endswith(".hd.mp4"):
            self.send_error(404)
            return
        body = self.payload
        self.send_response(200)
        self.send_header("Content-Type", self.content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args: object) -> None:
        pass


class DownloaderTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = Path(tempfile.mkdtemp(prefix="ab-download-"))
        self.id = "abcdefghij0123456789"
        self.script_dir = self.tmp / "animated-background-haos"
        self.script_dir.mkdir()
        self.script = self.script_dir / "update_videos.sh"
        shutil.copy(DOWNLOADER, self.script)
        (self.script_dir / "sources.json").write_text(
            '{"default": "%s"}\n' % self.id, encoding="utf-8"
        )
        self.video_dir = self.tmp / "videos"
        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), _VideoHandler)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.base = "http://127.0.0.1:%d/flixel" % self.server.server_port

    def tearDown(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        shutil.rmtree(self.tmp, ignore_errors=True)

    def run_downloader(self, base: str) -> subprocess.CompletedProcess[str]:
        env = os.environ.copy()
        env["ANIMATED_VIDEO_DIR"] = str(self.video_dir)
        env["ANIMATED_VIDEO_BASE"] = base
        return subprocess.run(
            ["sh", str(self.script), self.id],
            capture_output=True,
            text=True,
            timeout=60,
            env=env,
        )

    def target(self) -> Path:
        return self.video_dir / (self.id + ".hd.mp4")

    def test_downloads_and_installs_mp4(self) -> None:
        result = self.run_downloader(self.base)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("SAVED", result.stdout)
        self.assertEqual(self.target().read_bytes(), _VideoHandler.payload)

    def test_failed_download_keeps_previous_file(self) -> None:
        self.assertEqual(self.run_downloader(self.base).returncode, 0)
        before = self.target().read_bytes()
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=5)
        result = self.run_downloader(self.base)
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(self.target().read_bytes(), before)

    def test_rejects_non_mp4_response(self) -> None:
        _VideoHandler.payload = b"<html>" + b"x" * 64
        try:
            result = self.run_downloader(self.base)
        finally:
            _VideoHandler.payload = b"\x00\x00\x00\x18ftypisom" + b"\x00" * 40
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse(self.target().exists())

    def test_unknown_id_is_rejected(self) -> None:
        env = os.environ.copy()
        env["ANIMATED_VIDEO_DIR"] = str(self.video_dir)
        env["ANIMATED_VIDEO_BASE"] = self.base
        result = subprocess.run(
            ["sh", str(self.script), "zzzzzzzzzzzzzzzzzzzz"],
            capture_output=True,
            text=True,
            timeout=30,
            env=env,
        )
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("Unknown video id", result.stderr)


if __name__ == "__main__":
    unittest.main()
