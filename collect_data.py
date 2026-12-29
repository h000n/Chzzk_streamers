#!/usr/bin/env python3
"""result.xlsx 를 읽어 웹용 data.json 으로 변환합니다."""
import argparse
import json
import os
import subprocess
import sys
import tempfile
from datetime import datetime, timedelta, timezone

import pandas as pd

KST = timezone(timedelta(hours=9))


def parse_args():
    p = argparse.ArgumentParser(description="Excel 결과를 data.json 으로 변환")
    p.add_argument("--input", default="result.xlsx", help="입력 엑셀 파일 (기본: result.xlsx)")
    p.add_argument("--output", default="data.json", help="출력 JSON 파일 (기본: data.json)")
    p.add_argument("--sheet", default="0", help="시트 이름 또는 번호 (기본: 0 = 첫 번째 시트)")
    p.add_argument("--source-date", help="원본 변경 시각 (시간대를 포함한 ISO 8601)")
    return p.parse_args()


def read_excel(path, sheet):
    if not os.path.isfile(path):
        raise FileNotFoundError(f"입력 파일을 찾을 수 없습니다: {path}")
    sheet_name = int(sheet) if str(sheet).isdigit() else sheet
    try:
        df = pd.read_excel(path, sheet_name=sheet_name, engine="openpyxl")
    except Exception as e:  # 손상된 파일, 잘못된 시트 이름 등
        raise RuntimeError(f"엑셀 파일을 읽는 중 오류가 발생했습니다: {e}") from e

    df = df.dropna(how="all")
    df.columns = [str(c).strip() for c in df.columns]
    if df.empty:
        raise ValueError("엑셀에 읽을 수 있는 데이터가 없습니다.")
    return df


def source_date(path, explicit=None):
    """체크아웃 시각을 원본 변경 시각으로 오인하지 않는다."""
    if not explicit:
        try:
            def git(*args):
                return subprocess.check_output(
                    ["git", *args], stderr=subprocess.DEVNULL, text=True
                ).strip()
            if git("rev-parse", "--is-shallow-repository") != "false":
                return None
            if git("status", "--porcelain", "--", path):
                return None
            explicit = git("log", "-1", "--format=%cI", "--", path)
        except (OSError, subprocess.CalledProcessError):
            return None
    if not explicit:
        return None
    date = datetime.fromisoformat(explicit)
    if date.tzinfo is None:
        raise ValueError("원본 변경 시각에 시간대가 필요합니다.")
    return date.astimezone(KST).isoformat(timespec="seconds")


def build_payload(df, source, changed_at=None):
    required = ["스트리머 이름", "채널 URL", "팔로워 수", "등급"]
    if df.empty or not df.columns.is_unique or not set(required).issubset(df.columns):
        raise ValueError("필수 열 또는 데이터가 없습니다: " + ", ".join(required))
    df = df[required].copy()
    urls = df["채널 URL"].astype("string").str.strip()
    if not urls.str.fullmatch(r"https://chzzk\.naver\.com/(?:live/)?[^\s/?#]+", na=False).all() or urls.duplicated().any():
        raise ValueError("채널 URL이 비어 있거나 형식이 잘못되었거나 중복됩니다.")
    df["채널 URL"] = urls
    count = pd.to_numeric(df["팔로워 수"], errors="coerce")
    if count.isna().any() or (count < 0).any() or (count % 1 != 0).any():
        raise ValueError("팔로워 수는 0 이상의 정수여야 합니다.")
    df["팔로워 수"] = count.astype("int64")
    # to_json 은 NaN→null, numpy 숫자, 날짜를 모두 안전하게 처리합니다.
    split = json.loads(df.to_json(orient="split", force_ascii=False, date_format="iso"))
    return {
        "source_changed_at": changed_at,
        "source": os.path.basename(source),
        "row_count": len(split["data"]),
        "columns": split["columns"],
        "rows": split["data"],
    }


def write_json(payload, path):
    """임시 파일에 먼저 쓴 뒤 교체하여, 실패해도 기존 data.json 이 깨지지 않게 합니다."""
    try:
        with open(path, encoding="utf-8") as previous:
            if json.load(previous) == payload:
                return False
    except (FileNotFoundError, json.JSONDecodeError):
        pass
    directory = os.path.dirname(os.path.abspath(path))
    fd, tmp = tempfile.mkstemp(suffix=".json", dir=directory)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
        os.replace(tmp, path)
        return True
    except Exception:
        if os.path.exists(tmp):
            os.remove(tmp)
        raise


def main():
    args = parse_args()
    try:
        df = read_excel(args.input, args.sheet)
        payload = build_payload(df, args.input, source_date(args.input, args.source_date))
        if not write_json(payload, args.output):
            print("변경 사항이 없습니다.")
            return 0
    except FileNotFoundError as e:
        print(f"[오류] {e}", file=sys.stderr)
        return 1
    except (RuntimeError, ValueError) as e:
        print(f"[오류] {e}", file=sys.stderr)
        return 2
    except OSError as e:
        print(f"[오류] 파일을 저장하지 못했습니다: {e}", file=sys.stderr)
        return 3
    print(f"[완료] {payload['row_count']:,}행 → {args.output} ({payload['source_changed_at'] or '원본 변경일 미상'})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
