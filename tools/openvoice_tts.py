#!/usr/bin/env python3
"""Portable JSON adapter for OpenVoice V2 and MeloTTS."""
from __future__ import annotations
import argparse
import json
from pathlib import Path
import sys
import tempfile

def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", required=True)
    parser.add_argument("--request", required=True)
    args = parser.parse_args()
    root = Path(args.root).expanduser().resolve()
    if not (root / "openvoice").is_dir():
        raise SystemExit(f"Invalid OpenVoice repository: {root}")
    sys.path.insert(0, str(root))
    import torch
    from melo.api import TTS
    payload = json.loads(Path(args.request).read_text(encoding="utf-8"))
    requests = payload.get("requests", [])
    if not requests:
        raise SystemExit("No OpenVoice narration requested.")
    device = "cuda:0" if torch.cuda.is_available() else "cpu"
    if torch.backends.mps.is_available() and device == "cpu":
        torch.backends.mps.is_available = lambda: False
    model = TTS(language=payload.get("language", "FR"), device=device)
    speaker_key, speaker_id = next(iter(model.hps.data.spk2id.items()))
    reference = payload.get("reference")
    converter = source_se = target_se = None
    if reference:
        from openvoice import se_extractor
        from openvoice.api import ToneColorConverter
        converter_dir = root / "checkpoints_v2" / "converter"
        converter = ToneColorConverter(str(converter_dir / "config.json"), device=device)
        converter.load_ckpt(str(converter_dir / "checkpoint.pth"))
        source_se = torch.load(root / "checkpoints_v2" / "base_speakers" / "ses" / f"{speaker_key.lower().replace('_', '-')}.pth", map_location=device)
        target_se, _ = se_extractor.get_se(str(Path(reference).expanduser().resolve()), converter, vad=True)
    for item in requests:
        output = Path(item["output"]).expanduser().resolve()
        output.parent.mkdir(parents=True, exist_ok=True)
        if converter is None:
            model.tts_to_file(item["text"], speaker_id, str(output), speed=1.0)
            continue
        with tempfile.NamedTemporaryFile(suffix=".wav", delete=False, dir=output.parent) as handle:
            temporary = Path(handle.name)
        try:
            model.tts_to_file(item["text"], speaker_id, str(temporary), speed=1.0)
            converter.convert(audio_src_path=str(temporary), src_se=source_se, tgt_se=target_se, output_path=str(output), message="Demo Studio")
        finally:
            temporary.unlink(missing_ok=True)

if __name__ == "__main__":
    main()
