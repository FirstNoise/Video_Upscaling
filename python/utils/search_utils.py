# python/utils/search_utils.py (수정된 코드)

import os
import sys
from pathlib import Path

# 검색에서 제외할 시스템 관련 폴더 목록 정의 (이전과 동일)
EXCLUDE_DIRS = [
    'windows', 'program files', 'program files (x86)', 'programdata', 
    'recovery', '$recycle.bin', 'system volume information', 'dist', 'node_modules'
]

def is_system_path(potential_path):
    # ... (이전과 동일) ...
    path_parts = [part.lower() for part in Path(potential_path).parts]
    for excluded in EXCLUDE_DIRS:
        if excluded in path_parts:
            return True
    return False

# ⭐ 함수 시그니처 변경: last_modified와 search_roots 추가 ⭐
def find_folder_path_by_name(name: str, last_modified: int, search_roots: list[str]):
    """
    폴더 이름과 수정 시간을 기준으로 원본 모드 폴더를 찾아 코어 로직으로 넘긴다. (os.walk 방식)
    C 드라이브는 다운로드 폴더만 검색합니다.
    """
    TIME_TOLERANCE_MS = 1000 

    def error_handler(e):
        """os.walk 중 발생하는 오류를 무시하고 로그만 출력합니다."""
        print(f"[ERROR:SearchUtils:onError] Access denied or path not found: {e}", file=sys.stderr)

    # 실제 검색할 경로 목록을 새로 만듭니다.
    actual_search_paths = []
    for root in search_roots:
        root_path = Path(root)
        if root_path.drive.lower() == 'c:':
            # C 드라이브는 사용자의 다운로드 폴더만 추가
            downloads_path = Path(os.path.expanduser('~')) / 'Downloads'
            if downloads_path.exists():
                actual_search_paths.append(str(downloads_path))
        else:
            # D, E 등 다른 드라이브는 전체 경로 추가 (시스템 폴더는 os.walk에서 제외)
            actual_search_paths.append(root)

    # 실제 검색 실행
    for search_root in actual_search_paths:
        print(f"[DEBUG:SearchUtils] Checking search root: {search_root} (Targeted)", file=sys.stderr)
        search_root_path = Path(search_root)
        
        if not search_root_path.exists():
            continue
            
        try:
            for root, dirs, files in os.walk(search_root_path, onerror=error_handler):
                # is_system_path를 사용하여 하위 탐색 차단 (C:\Users\... 내 시스템 폴더 대비)
                dirs[:] = [d for d in dirs if not is_system_path(Path(root) / d)]

                if name in dirs:
                    found_path = os.path.join(root, name)
                    if os.path.isdir(found_path) and not is_system_path(found_path):
                        fs_modified_time_ms = int(os.stat(found_path).st_mtime * 1000)
                        
                        if abs(fs_modified_time_ms - last_modified) <= TIME_TOLERANCE_MS:
                            print(f"[DEBUG:SearchUtils] Found matching folder (time fuzzy match): {found_path} | FS Time: {fs_modified_time_ms} | Target Time: {last_modified}", file=sys.stderr)
                            return found_path 
        except Exception as e:
            print(f"[ERROR:SearchUtils] Unexpected critical error while searching {search_root}: {e}", file=sys.stderr)
            continue
            
    print(f"[DEBUG:SearchUtils] Failed to find source folder for {name}", file=sys.stderr)
    return None


# ⭐ 파일도 검색 대상에 포함 (추가된 부분)
def find_image_path_by_name(name: str, last_modified: int, search_roots: list[str]):
    """
    폴더 이름과 수정 시간을 기준으로 원본 모드 폴더를 찾아 코어 로직으로 넘긴다. (os.walk 방식)
    C 드라이브는 다운로드 폴더만 검색합니다.
    """
    TIME_TOLERANCE_MS = 1000 

    def error_handler(e):
        """os.walk 중 발생하는 오류를 무시하고 로그만 출력합니다."""
        print(f"[ERROR:SearchUtils:onError] Access denied or path not found: {e}", file=sys.stderr)

    # 실제 검색할 경로 목록을 새로 만듭니다.
    actual_search_paths = []
    for root in search_roots:
        root_path = Path(root)
        if root_path.drive.lower() == 'c:':
            # C 드라이브는 사용자의 다운로드 폴더만 추가
            downloads_path = Path(os.path.expanduser('~')) / 'Downloads'
            if downloads_path.exists():
                actual_search_paths.append(str(downloads_path))
        else:
            # D, E 등 다른 드라이브는 전체 경로 추가 (시스템 폴더는 os.walk에서 제외)
            actual_search_paths.append(root)

    # 실제 검색 실행
    for search_root in actual_search_paths:
        print(f"[DEBUG:SearchUtils] Checking search root: {search_root} (Targeted)", file=sys.stderr)
        search_root_path = Path(search_root)
        
        if not search_root_path.exists():
            continue
        try:
            for root, dirs, files in os.walk(search_root_path, onerror=error_handler):
                # is_system_path를 사용하여 하위 탐색 차단 (C:\Users\... 내 시스템 폴더 대비)
                dirs[:] = [d for d in dirs if not is_system_path(Path(root) / d)]
                if name in files:
                    found_path = os.path.join(root, name)
                    if os.path.isfile(found_path):
                        fs_modified_time_ms = int(os.stat(found_path).st_mtime * 1000)
                        if abs(fs_modified_time_ms - last_modified) <= TIME_TOLERANCE_MS:
                            return found_path
                        else:
                            print(f"[DEBUG:SearchUtils] Found name match but time mismatch: {found_path} | FS Time: {fs_modified_time_ms} | Target Time: {last_modified}", file=sys.stderr) 
        except Exception as e:
            print(f"[ERROR:SearchUtils] Unexpected critical error while searching {search_root}: {e}", file=sys.stderr)
            continue
            
    print(f"[DEBUG:SearchUtils] Failed to find source folder for {name}", file=sys.stderr)
    return None