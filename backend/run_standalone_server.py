import os
import sys
from pathlib import Path
import threading
import subprocess
import re
import json
import glob
import shutil
import tkinter as tk
from tkinter import messagebox, font, filedialog, ttk, simpledialog
import io
import time
from datetime import datetime, timedelta
from socketserver import ThreadingMixIn
from wsgiref.simple_server import make_server, WSGIServer, WSGIRequestHandler
from config.version import SERVER_VERSION, DEFAULT_MIN_APP_VERSION, get_version_info

if sys.stdout is None:
    sys.stdout = io.StringIO()
if sys.stderr is None:
    sys.stderr = io.StringIO()

SERVER_PORT = 1947
CLOUDFLARE_CUSTOM_DOMAIN = "https://homestockmodule.bullionkart.com/api"

class ThreadedWSGIServer(ThreadingMixIn, WSGIServer):
    daemon_threads = True
    allow_reuse_address = True

class QuietWSGIHandler(WSGIRequestHandler):
    def log_message(self, format, *args):
        pass

    def address_string(self):
        return str(self.client_address[0])

    def get_stderr(self):
        return sys.stderr or io.StringIO()

def kill_port(port):
    try:
        import socket
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            s.settimeout(0.2)
            if s.connect_ex(('127.0.0.1', port)) != 0:
                return
        cmd = f'for /f "tokens=5" %a in (\'netstat -aon ^| findstr ":{port} " ^| findstr "LISTENING"\') do taskkill /F /PID %a'
        subprocess.run(cmd, shell=True, capture_output=True, creationflags=subprocess.CREATE_NO_WINDOW)
    except Exception:
        pass

def find_cloudflared():
    exe_dir = get_exe_dir()
    candidates = [
        os.path.join(exe_dir, "cloudflared.exe"),
        os.path.join(exe_dir, "..", "apps", "cloudflared.exe"),
        os.path.join(os.path.dirname(sys.executable), "cloudflared.exe"),
        r"C:\Program Files (x86)\cloudflared\cloudflared.exe",
        r"C:\Program Files\cloudflared\cloudflared.exe",
        os.path.join(os.environ.get("LOCALAPPDATA", ""), "cloudflared", "cloudflared.exe"),
        os.path.join(os.environ.get("USERPROFILE", ""), "cloudflared.exe"),
        r"C:\cloudflared\cloudflared.exe",
        r"C:\cloudflared.exe",
    ]
    for c in candidates:
        if os.path.isfile(c):
            return os.path.abspath(c)
    cf = shutil.which("cloudflared")
    if cf:
        return cf
    return None

def find_pg_dump():
    p = shutil.which("pg_dump")
    if p:
        return p
    for drive in ['C', 'D', 'E', 'F', 'G']:
        patterns = [
            f"{drive}:\\Program Files\\PostgreSQL\\*\\bin\\pg_dump.exe",
            f"{drive}:\\Program Files (x86)\\PostgreSQL\\*\\bin\\pg_dump.exe",
            f"{drive}:\\PostgreSQL\\*\\bin\\pg_dump.exe",
            f"{drive}:\\PostgreSQL\\bin\\pg_dump.exe",
        ]
        for pattern in patterns:
            matches = glob.glob(pattern)
            if matches:
                matches.sort()
                return matches[-1]
    return None

def generate_sql_backup(sql_path, h, p, u, pw, n):
    import psycopg2
    from datetime import datetime
    try:
        conn = psycopg2.connect(host=h, port=int(p), user=u, password=pw, dbname=n)
        cur = conn.cursor()
        cur.execute("""
            SELECT table_name FROM information_schema.tables 
            WHERE table_schema='public' AND table_type='BASE TABLE'
            ORDER BY table_name
        """)
        tables = [row[0] for row in cur.fetchall()]
        with open(sql_path, 'w', encoding='utf-8') as f:
            f.write(f"-- Stock Module Database Backup (SQL)\n-- Generated on {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}\n\n")
            for table in tables:
                cur.execute(f'SELECT * FROM "{table}"')
                rows = cur.fetchall()
                if not rows:
                    continue
                cur.execute(f"""
                    SELECT column_name FROM information_schema.columns 
                    WHERE table_schema='public' AND table_name='{table}'
                    ORDER BY ordinal_position
                """)
                cols = [f'"{r[0]}"' for r in cur.fetchall()]
                cols_str = ", ".join(cols)
                f.write(f"-- Data for {table}\n")
                for row in rows:
                    vals = []
                    for v in row:
                        if v is None:
                            vals.append("NULL")
                        elif isinstance(v, (int, float)):
                            vals.append(str(v))
                        elif isinstance(v, bool):
                            vals.append("TRUE" if v else "FALSE")
                        else:
                            clean_v = str(v).replace("'", "''")
                            vals.append(f"'{clean_v}'")
                    f.write(f'INSERT INTO "{table}" ({cols_str}) VALUES ({", ".join(vals)});\n')
                f.write("\n")
        cur.close()
        conn.close()
        return True
    except Exception as e:
        print(f"SQL fallback generation error: {e}")
        return False

def get_exe_dir():
    if getattr(sys, 'frozen', False):
        return os.path.dirname(sys.executable)
    dev_apps = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'apps'))
    if os.path.isdir(dev_apps):
        return dev_apps
    return os.path.dirname(os.path.abspath(__file__))

def get_config_file():
    return os.path.join(get_exe_dir(), 'server_config.json')

def extract_device_entries(raw):
    """
    Parses allowed_devices in any format:
    - dict: {"uuid": "Device Name"} or {"Device Name": "uuid"}
    - list of dicts: [{"name": "...", "uuid": "..."}]
    - list of strings: ["uuid", "uuid = name", "name : uuid", "uuid # name"]
    Returns a list of dicts: [{'uuid': '...', 'name': '...'}]
    """
    entries = []
    if isinstance(raw, dict):
        for k, v in raw.items():
            k_str, v_str = str(k).strip(), str(v).strip()
            if '-' in k_str or k_str.startswith('dev-') or len(k_str) >= 16:
                entries.append({'uuid': k_str.lower(), 'name': v_str})
            elif '-' in v_str or v_str.startswith('dev-') or len(v_str) >= 16:
                entries.append({'uuid': v_str.lower(), 'name': k_str})
            else:
                entries.append({'uuid': k_str.lower(), 'name': v_str})
    elif isinstance(raw, list):
        for item in raw:
            if isinstance(item, dict):
                u = str(item.get('uuid') or item.get('id') or '').strip().lower()
                n = str(item.get('name') or item.get('device') or item.get('device_name') or '').strip()
                if u:
                    entries.append({'uuid': u, 'name': n})
            elif isinstance(item, str):
                line = item.strip()
                if not line:
                    continue
                sep = None
                for candidate in ('=', ':', '#'):
                    if candidate in line:
                        sep = candidate
                        break

                if sep:
                    parts = line.split(sep, 1)
                    p0, p1 = parts[0].strip(), parts[1].strip()
                    if '-' in p0 or p0.startswith('dev-') or len(p0) >= 16:
                        entries.append({'uuid': p0.lower(), 'name': p1})
                    else:
                        entries.append({'uuid': p1.lower(), 'name': p0})
                else:
                    entries.append({'uuid': line.lower(), 'name': ''})
    return entries

def load_config():
    default_cfg = {
        "data_dir": get_exe_dir(),
        "db_host": "127.0.0.1",
        "db_port": "5432",
        "db_name": "stock_module",
        "db_user": "postgres",
        "db_password": "1947",
        "cf_token": "",
        "allowed_devices": {
            "0cdf6702-e0cc-49f6-8516-db464e60f5e8": "This Server PC"
        }
    }
    cfg_file = get_config_file()
    if os.path.isfile(cfg_file):
        try:
            with open(cfg_file, 'r', encoding='utf-8') as f:
                saved = json.load(f)
                default_cfg.update(saved)
        except Exception:
            pass
            
    env_dir = os.environ.get('STOCK_DATA_DIR')
    if env_dir and os.path.isdir(env_dir):
        default_cfg['data_dir'] = os.path.abspath(env_dir)
        
    return default_cfg

def save_config(cfg_updates):
    current = load_config()
    current.update(cfg_updates)
    cfg_file = get_config_file()
    try:
        with open(cfg_file, 'w', encoding='utf-8') as f:
            json.dump(current, f, indent=2)
    except Exception as e:
        print(f"Error saving server_config.json: {e}")

def ensure_pg_database(host, port, user, password, dbname):
    import psycopg2
    from psycopg2.extensions import ISOLATION_LEVEL_AUTOCOMMIT
    try:
        conn = psycopg2.connect(
            host=host, port=int(port), user=user, password=password, dbname=dbname, connect_timeout=3
        )
        conn.close()
        return True, "Connected successfully"
    except Exception as e:
        err_str = str(e)
        if "does not exist" in err_str.lower():
            try:
                conn = psycopg2.connect(
                    host=host, port=int(port), user=user, password=password, dbname='postgres', connect_timeout=3
                )
                conn.set_isolation_level(ISOLATION_LEVEL_AUTOCOMMIT)
                cur = conn.cursor()
                cur.execute(f'CREATE DATABASE "{dbname}";')
                cur.close()
                conn.close()
                return True, f"Database '{dbname}' created successfully"
            except Exception as e2:
                return False, f"Could not auto-create database '{dbname}': {e2}"
        return False, err_str

def _safe_dumpdata(targets, db_alias, out_path, exclude=None):
    """Writes Django dumpdata atomically via a .tmp file so failed dumps never overwrite existing backups with 0 bytes."""
    from django.core.management import call_command
    tmp_path = out_path + '.tmp'
    try:
        kwargs = {'database': db_alias, 'indent': 2}
        if exclude:
            kwargs['exclude'] = exclude
        with open(tmp_path, 'w', encoding='utf-8') as f:
            call_command('dumpdata', *targets, stdout=f, **kwargs)
        if os.path.isfile(tmp_path) and os.path.getsize(tmp_path) >= 2:
            os.replace(tmp_path, out_path)
            return True
    except Exception as err:
        print(f"dumpdata error ({db_alias}): {err}")
    finally:
        if os.path.isfile(tmp_path):
            try:
                os.remove(tmp_path)
            except Exception:
                pass
    return False


def perform_backup(data_dir=None, config=None, status_callback=None):
    try:
        if not config:
            config = load_config()
        if not data_dir:
            data_dir = config.get('data_dir') or get_exe_dir()
        os.makedirs(data_dir, exist_ok=True)
        
        # Resolve Main Stock and Exempted Stock directories safely
        main_dir = data_dir
        p_obj = Path(data_dir)
        if p_obj.name.lower() in ('data', 'main_stock', 'stock_module'):
            exempted_dir = str(p_obj.parent / 'Exempted_Stock')
        else:
            exempted_dir = os.path.join(data_dir, 'Exempted_Stock')
        os.makedirs(exempted_dir, exist_ok=True)
        os.makedirs(os.path.join(exempted_dir, 'media'), exist_ok=True)

        main_sqlite_src = os.path.join(main_dir, 'stock_module.sqlite3')
        exempted_sqlite_src = os.path.join(exempted_dir, 'exempted_stock.sqlite3')

        bkp_main_sqlite = os.path.join(main_dir, 'backup_stock_module.sqlite3')
        json_path = os.path.join(main_dir, 'backup_data.json')

        bkp_exempted_sqlite = os.path.join(exempted_dir, 'backup_exempted_stock.sqlite3')
        exempted_json_path = os.path.join(exempted_dir, 'exempted_products_backup.json')

        if status_callback:
            status_callback("Creating SQLite database backup...")

        try:
            from config.backup_utils import backup_sqlite_file
            backup_sqlite_file(main_sqlite_src, bkp_main_sqlite)
            backup_sqlite_file(exempted_sqlite_src, bkp_exempted_sqlite)
        except Exception as sq_err:
            print(f"SQLite hot backup notice: {sq_err}")

        if status_callback:
            status_callback("Creating JSON data backup...")

        # 2. Django dumpdata (atomic write so existing JSON is never wiped on error)
        try:
            os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings')
            import django
            django.setup()

            exclude_models = ['products.SystemSettings', 'products.PriceConfig', 'contenttypes', 'auth.Permission']
            if not _safe_dumpdata(['products'], 'default', json_path, exclude=exclude_models):
                from django.apps import apps
                safe_models = [
                    f"products.{m.__name__}"
                    for m in apps.get_app_config('products').get_models()
                    if m.__name__ not in ('SystemSettings', 'PriceConfig')
                ]
                _safe_dumpdata(safe_models, 'default', json_path)

            _safe_dumpdata(['exempted_products'], 'exempted_db', exempted_json_path)
        except Exception as dump_err:
            print(f"dumpdata outer error: {dump_err}")

        if status_callback:
            status_callback("Backup updated successfully!")

        return True, "Backup completed successfully"
    except Exception as e:
        return False, str(e)


def copy_tree_safe(src, dst):
    """Safely and recursively copies all media assets with transient locked-file retries."""
    if not src or not os.path.exists(src):
        return 0, 0
    os.makedirs(dst, exist_ok=True)
    count = 0
    total_bytes = 0
    for root, _, files in os.walk(src):
        for f in files:
            s_file = os.path.join(root, f)
            rel = os.path.relpath(s_file, src)
            d_file = os.path.join(dst, rel)
            os.makedirs(os.path.dirname(d_file), exist_ok=True)
            for _ in range(3):
                try:
                    shutil.copy2(s_file, d_file)
                    count += 1
                    total_bytes += os.path.getsize(s_file)
                    break
                except Exception:
                    time.sleep(0.1)
    return count, total_bytes


def perform_full_dedicated_backup(target_root, note_text="", config=None, progress_callback=None):
    r"""
    Performs full dedicated backup into target_root:
    SM_Backup\
      <Date-Time_Folder>\
        Stock_Module\
          backup_database.sql
          backup_data.json
          media\
        Exempted_Stock\
          exempted_backup_database.sql
          exempted_products_backup.json
          media\
        note.txt
    """
    try:
        if not config:
            config = load_config()

        stock_dir = os.path.join(target_root, "Stock_Module")
        exempted_dir = os.path.join(target_root, "Exempted_Stock")
        os.makedirs(stock_dir, exist_ok=True)
        os.makedirs(exempted_dir, exist_ok=True)

        data_dir_cfg = config.get('data_dir') or get_exe_dir()
        p_cfg = Path(data_dir_cfg)
        ex_data_dir_cfg = str(p_cfg.parent / 'Exempted_Stock') if p_cfg.name.lower() in ('data', 'main_stock', 'stock_module') else os.path.join(data_dir_cfg, 'Exempted_Stock')

        main_sqlite_src = os.path.join(data_dir_cfg, 'stock_module.sqlite3')
        ex_sqlite_src = os.path.join(ex_data_dir_cfg, 'exempted_stock.sqlite3')

        stock_sqlite_path = os.path.join(stock_dir, 'stock_module.sqlite3')
        stock_json_path = os.path.join(stock_dir, 'backup_data.json')
        exempted_sqlite_path = os.path.join(exempted_dir, 'exempted_stock.sqlite3')
        exempted_json_path = os.path.join(exempted_dir, 'exempted_products_backup.json')

        from config.backup_utils import backup_sqlite_file

        # 1. Main Stock SQLite hot-backup
        if progress_callback:
            progress_callback(15, "Backing up Main Stock Database (SQLite)...")
        backup_sqlite_file(main_sqlite_src, stock_sqlite_path)

        # 2. Exempted Stock SQLite hot-backup
        if progress_callback:
            progress_callback(35, "Backing up Exempted Stock Database (SQLite)...")
        backup_sqlite_file(ex_sqlite_src, exempted_sqlite_path)

        # 3. JSON dumps via Django dumpdata
        if progress_callback:
            progress_callback(55, "Exporting Main Stock JSON data...")
        os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings')
        import django
        django.setup()
        from django.core.management import call_command

        exclude_models = ['products.SystemSettings', 'products.PriceConfig', 'contenttypes', 'auth.Permission']
        if not _safe_dumpdata(['products'], 'default', stock_json_path, exclude=exclude_models):
            try:
                from django.apps import apps
                safe_models = [f"products.{m.__name__}" for m in apps.get_app_config('products').get_models() if m.__name__ not in ('SystemSettings', 'PriceConfig')]
                _safe_dumpdata(safe_models, 'default', stock_json_path)
            except Exception as e_inner:
                print(f"Main dump error: {e_inner}")

        if progress_callback:
            progress_callback(70, "Exporting Exempted Stock JSON data...")
        _safe_dumpdata(['exempted_products'], 'exempted_db', exempted_json_path)

        # 4. Comprehensive Media assets copy (Main Stock & Exempted Stock)
        if progress_callback:
            progress_callback(85, "Backing up all product images & media assets...")
        data_dir = config.get('data_dir') or get_exe_dir()
        p_obj = Path(data_dir)

        # Collect all candidate source directories for Main Stock media
        main_media_candidates = []
        if os.path.isdir(os.path.join(data_dir, 'media')):
            main_media_candidates.append(os.path.join(data_dir, 'media'))
        if p_obj.parent and os.path.isdir(str(p_obj.parent / 'Data' / 'media')):
            main_media_candidates.append(str(p_obj.parent / 'Data' / 'media'))
        if os.path.isdir(os.path.join(get_exe_dir(), 'media')):
            main_media_candidates.append(os.path.join(get_exe_dir(), 'media'))

        # Collect all candidate source directories for Exempted Stock media
        exempted_media_candidates = []
        if p_obj.name.lower() in ('data', 'main_stock') and p_obj.parent:
            ex_cand = str(p_obj.parent / 'Exempted_Stock' / 'media')
            if os.path.isdir(ex_cand):
                exempted_media_candidates.append(ex_cand)
        if os.path.isdir(os.path.join(data_dir, 'Exempted_Stock', 'media')):
            exempted_media_candidates.append(os.path.join(data_dir, 'Exempted_Stock', 'media'))
        if os.path.isdir(os.path.join(data_dir, 'media', 'exempted')):
            exempted_media_candidates.append(os.path.join(data_dir, 'media', 'exempted'))

        total_main_media_files = 0
        total_main_media_bytes = 0
        for src_m in list(dict.fromkeys(main_media_candidates)):
            c, b = copy_tree_safe(src_m, os.path.join(stock_dir, 'media'))
            total_main_media_files += c
            total_main_media_bytes += b

        total_ex_media_files = 0
        total_ex_media_bytes = 0
        for src_em in list(dict.fromkeys(exempted_media_candidates)):
            c, b = copy_tree_safe(src_em, os.path.join(exempted_dir, 'media'))
            total_ex_media_files += c
            total_ex_media_bytes += b

        # 5. Backup server_config.json for 100% full configuration & device recovery
        cfg_path = get_config_file()
        if os.path.isfile(cfg_path):
            try:
                shutil.copy2(cfg_path, os.path.join(target_root, 'server_config.json'))
            except Exception:
                pass

        # 6. Generate detailed audit & integrity note.txt
        if progress_callback:
            progress_callback(95, "Generating backup report & note...")
        note_path = os.path.join(target_root, 'note.txt')
        now_str = datetime.now().strftime("%d-%m-%Y %I:%M:%S %p")

        main_sql_size = os.path.getsize(stock_sqlite_path) if os.path.isfile(stock_sqlite_path) else 0
        main_json_size = os.path.getsize(stock_json_path) if os.path.isfile(stock_json_path) else 0
        ex_sql_size = os.path.getsize(exempted_sqlite_path) if os.path.isfile(exempted_sqlite_path) else 0
        ex_json_size = os.path.getsize(exempted_json_path) if os.path.isfile(exempted_json_path) else 0

        note_content = (
            "==================================================\n"
            "SM - STOCK & EXEMPTED MODULE DEDICATED BACKUP\n"
            "==================================================\n"
            f"Backup Date & Time: {now_str}\n"
            f"Backup Location:    {target_root}\n"
            f"Databases:          stock_module.sqlite3 (Main), exempted_stock.sqlite3 (Exempted)\n\n"
            "BACKUP INVENTORY & INTEGRITY REPORT:\n"
            "  • Stock_Module/\n"
            f"      - stock_module.sqlite3 ({main_sql_size / (1024*1024):.2f} MB, SQLite database)\n"
            f"      - backup_data.json ({main_json_size / (1024*1024):.2f} MB, JSON records)\n"
            f"      - media/ ({total_main_media_files} images & asset files, {total_main_media_bytes / (1024*1024):.2f} MB)\n\n"
            "  • Exempted_Stock/\n"
            f"      - exempted_stock.sqlite3 ({ex_sql_size / (1024*1024):.2f} MB, SQLite database)\n"
            f"      - exempted_products_backup.json ({ex_json_size / (1024*1024):.2f} MB, JSON records)\n"
            f"      - media/ ({total_ex_media_files} images & asset files, {total_ex_media_bytes / (1024*1024):.2f} MB)\n\n"
            "  • server_config.json (Configuration & Allowed Devices)\n"
            "  • note.txt (Audit Notes & Verification)\n\n"
            "--------------------------------------------------\n"
            "USER BACKUP NOTE:\n"
            "--------------------------------------------------\n"
            f"{note_text.strip() if note_text and note_text.strip() else 'No note provided.'}\n"
            "==================================================\n"
        )
        with open(note_path, 'w', encoding='utf-8') as fn:
            fn.write(note_content)

        if progress_callback:
            progress_callback(100, "Dedicated backup completed successfully!")

        return True, "Backup completed successfully"
    except Exception as e:
        return False, str(e)



class ServerApp:
    def __init__(self, root):
        self.root = root
        self.root.title(f"SM - Server v{SERVER_VERSION}")
        self.root.geometry("740x516")
        self.root.resizable(False, False)
        self.root.configure(bg="#F8FAFC")
        self.center_window(740, 516)

        # Apply Window Icon
        ico_candidates = [
            os.path.join(getattr(sys, '_MEIPASS', ''), 'sm_server.ico'),
            os.path.join(get_exe_dir(), 'sm_server.ico'),
            os.path.join(os.path.dirname(os.path.abspath(__file__)), 'sm_server.ico'),
        ]
        for ic in ico_candidates:
            if os.path.isfile(ic):
                try:
                    self.root.iconbitmap(ic)
                    break
                except Exception:
                    pass

        self.httpd = None
        self.cf_proc = None
        self._loading = True
        self._dot_count = 0
        self._tunnel_url = ""

        # Load config
        self.config = load_config()
        cfg_file = get_config_file()
        first_run = not os.path.isfile(cfg_file)

        if first_run:
            self.root.withdraw()
            pick_custom = messagebox.askyesno(
                "Storage Setup",
                "Welcome to SM - Server!\n\n"
                "Would you like to select a custom folder to store product media and backup files?\n\n"
                "• Click [Yes] to choose an existing or new folder.\n"
                "• Click [No] to use the default server folder."
            )
            if pick_custom:
                chosen = filedialog.askdirectory(title="Select Folder to Store Product Media & Backups")
                if chosen:
                    self.config['data_dir'] = os.path.abspath(chosen)
            save_config(self.config)
            self.root.deiconify()

        # ── LOADING SCREEN ──────────────────────────────────────────
        self.loading_frame = tk.Frame(root, bg="#F8FAFC")
        self.loading_frame.place(relx=0, rely=0, relwidth=1, relheight=1)

        tk.Label(self.loading_frame, text="SM - SERVER",
                 font=("Segoe UI", 16, "bold"), bg="#F8FAFC", fg="#0F172A"
        ).place(relx=0.5, rely=0.32, anchor="center")

        self.loading_label = tk.Label(self.loading_frame, text="Starting HTTP engine & database services...",
                 font=("Segoe UI", 11, "bold"), bg="#F8FAFC", fg="#0F172A")
        self.loading_label.place(relx=0.5, rely=0.42, anchor="center")

        self.loading_sublabel = tk.Label(self.loading_frame, text="Please wait while services initialize...",
                 font=("Segoe UI", 9), bg="#F8FAFC", fg="#64748B")
        self.loading_sublabel.place(relx=0.5, rely=0.48, anchor="center")

        bar_bg = tk.Frame(self.loading_frame, bg="#E2E8F0", width=360, height=6)
        bar_bg.place(relx=0.5, rely=0.57, anchor="center")
        self.bar_fill = tk.Frame(bar_bg, bg="#4F46E5", width=0, height=6)
        self.bar_fill.place(x=0, y=0)
        self._bar_width = 360
        self._bar_pos = 0
        self._bar_going_right = True

        # ── LIVE SCREEN ──────────────────────────────────────────────
        self.live_frame = tk.Frame(root, bg="#F8FAFC")

        # Top Header Bar
        header_bar = tk.Frame(self.live_frame, bg="#F8FAFC")
        header_bar.place(x=24, y=14, width=692, height=44)
        self.header_bar = header_bar

        tk.Label(
            header_bar, text=f"SM - Server v{SERVER_VERSION}",
            font=("Segoe UI", 15, "bold"), bg="#F8FAFC", fg="#0F172A"
        ).pack(side="left", anchor="w")

        # Status Pills container (Right-aligned in header)
        pills_frame = tk.Frame(header_bar, bg="#F8FAFC")
        pills_frame.pack(side="right", anchor="e")

        # 1. Server pill
        tk.Label(pills_frame, text="⚡ Server:", font=("Segoe UI", 9, "bold"), bg="#F8FAFC", fg="#475569").pack(side="left", padx=(0, 4))
        self.srv_status = tk.Label(pills_frame, text="Starting...", font=("Segoe UI", 9, "bold"), bg="#F8FAFC", fg="#F59E0B")
        self.srv_status.pack(side="left", padx=(0, 14))

        # 2. DB pill
        tk.Label(pills_frame, text="🐘 DB:", font=("Segoe UI", 9, "bold"), bg="#F8FAFC", fg="#475569").pack(side="left", padx=(0, 4))
        self.db_status = tk.Label(pills_frame, text="Connecting...", font=("Segoe UI", 9, "bold"), bg="#F8FAFC", fg="#64748B")
        self.db_status.pack(side="left", padx=(0, 14))

        # 3. Tunnel pill
        tk.Label(pills_frame, text="🌐 Tunnel:", font=("Segoe UI", 9, "bold"), bg="#F8FAFC", fg="#475569").pack(side="left", padx=(0, 4))
        self.tunnel_status = tk.Label(pills_frame, text="...", font=("Segoe UI", 9, "bold"), bg="#F8FAFC", fg="#64748B")
        self.tunnel_status.pack(side="left")

        # ── Backup Reminder Banner (Appears if user hasn't backed up in >= 3 days) ──
        self.backup_banner = tk.Frame(self.live_frame, bg="#FEF3C7", bd=0, highlightthickness=1, highlightbackground="#FCD34D")
        banner_left = tk.Frame(self.backup_banner, bg="#FEF3C7")
        banner_left.pack(side="left", fill="x", expand=True, padx=(12, 0))

        self.lbl_banner_msg = tk.Label(
            banner_left, text="⚠️ You haven't taken a backup in 3 days! Please backup your data.",
            font=("Segoe UI", 8, "bold"), fg="#92400E", bg="#FEF3C7"
        )
        self.lbl_banner_msg.pack(side="left")

        banner_right = tk.Frame(self.backup_banner, bg="#FEF3C7")
        banner_right.pack(side="right", padx=(0, 8))

        tk.Button(
            banner_right, text="📦 Backup Now", font=("Segoe UI", 8, "bold"),
            bg="#D97706", fg="#FFFFFF", activebackground="#B45309", activeforeground="#FFFFFF",
            relief="flat", cursor="hand2", padx=10, pady=2,
            command=self.on_backup_data
        ).pack(side="left", padx=(0, 6))

        tk.Button(
            banner_right, text="✕", font=("Segoe UI", 8, "bold"),
            bg="#FEF3C7", fg="#78350F", activebackground="#FDE68A", activeforeground="#78350F",
            relief="flat", cursor="hand2", padx=6, pady=2,
            command=self.hide_backup_banner
        ).pack(side="left")

        # ── Info Card (White rounded-look box) ─────────────────────────
        self.info_card = tk.Frame(self.live_frame, bg="#FFFFFF", bd=0,
                                  highlightthickness=1, highlightbackground="#CBD5E1")

        # Line 1: Database & Migration Schema
        tk.Label(self.info_card, text="🗄️ Database:", font=("Segoe UI", 9, "bold"),
                 bg="#FFFFFF", fg="#334155").place(x=14, y=10)
        self.db_details_lbl = tk.Label(
            self.info_card,
            text="SQLite (Local WAL) — stock_module.sqlite3",
            font=("Segoe UI", 9, "bold"), bg="#FFFFFF", fg="#2563EB"
        )
        self.db_details_lbl.place(x=130, y=10)

        self.migration_status_lbl = tk.Label(
            self.info_card,
            text="Syncing schema in background...",
            font=("Segoe UI", 8, "bold"), bg="#FFFFFF", fg="#D97706"
        )
        self.migration_status_lbl.place(x=460, y=10)

        # Line 2: Localhost
        tk.Label(self.info_card, text="💻 Localhost:", font=("Segoe UI", 9, "bold"),
                 bg="#FFFFFF", fg="#334155").place(x=14, y=36)
        self.local_lbl = tk.Label(
            self.info_card,
            text=f"http://127.0.0.1:{SERVER_PORT}/api",
            font=("Segoe UI", 9, "bold"), bg="#FFFFFF", fg="#059669"
        )
        self.local_lbl.place(x=130, y=36)

        # Line 3: Cloudflare Domain
        tk.Label(self.info_card, text="🌐 Cloudflare:", font=("Segoe UI", 9, "bold"),
                 bg="#FFFFFF", fg="#334155").place(x=14, y=64)
        self.network_lbl = tk.Label(
            self.info_card,
            text=CLOUDFLARE_CUSTOM_DOMAIN if self.config.get('enable_cloudflare', True) else "(Disabled in Settings)",
            font=("Segoe UI", 9), bg="#FFFFFF", fg="#0F172A" if self.config.get('enable_cloudflare', True) else "#94A3B8"
        )
        self.network_lbl.place(x=130, y=64)

        # Line 4: Unified Storage (SQLite DB + Media + Auto-Backup)
        tk.Label(self.info_card, text="📁 Storage:", font=("Segoe UI", 9, "bold"),
                 bg="#FFFFFF", fg="#334155").place(x=14, y=92)
        storage_dir = self.config.get('data_dir', '')
        storage_p = Path(storage_dir) if storage_dir else None
        if storage_p and storage_p.name.lower() in ('data', 'main_stock', 'stock_module') and storage_p.parent:
            storage_display = str(storage_p.parent)
        else:
            storage_display = storage_dir
        self.storage_lbl = tk.Label(
            self.info_card,
            text=storage_display,
            font=("Segoe UI", 8), bg="#FFFFFF", fg="#64748B"
        )
        self.storage_lbl.place(x=130, y=92)

        # ── Live Activity Console Box ────────────────────────────────
        self.console_frame = tk.Frame(self.live_frame, bg="#0F172A", bd=0,
                                      highlightthickness=1, highlightbackground="#334155")

        tk.Label(self.console_frame, text="SYSTEM ACTIVITY & SERVICE LOG",
                 font=("Segoe UI", 8, "bold"), bg="#0F172A", fg="#94A3B8"
        ).place(x=14, y=6)

        self.console_text = tk.Text(
            self.console_frame, bg="#0F172A", fg="#F1F5F9",
            insertbackground="#38BDF8", selectbackground="#1E293B",
            font=("Consolas", 8), relief="flat", bd=0,
            padx=10, pady=4, state="disabled", wrap="word"
        )
        self.console_text.place(x=4, y=26, width=684, height=164)

        # ── Action Buttons Row ───────────────────────────────────────
        self.btn_bar = tk.Frame(self.live_frame, bg="#F8FAFC")

        tk.Button(
            self.btn_bar, text="💾 Backup",
            font=("Segoe UI", 9, "bold"),
            bg="#059669", fg="white",
            activebackground="#047857", activeforeground="white",
            relief="flat", cursor="hand2",
            command=self.on_backup_data
        ).place(x=0, y=0, width=130, height=36)

        tk.Button(
            self.btn_bar, text="📥 Import Data",
            font=("Segoe UI", 9, "bold"),
            bg="#D97706", fg="white",
            activebackground="#B45309", activeforeground="white",
            relief="flat", cursor="hand2",
            command=self.on_import_data
        ).place(x=140, y=0, width=132, height=36)

        tk.Button(
            self.btn_bar, text="⚙️ Settings",
            font=("Segoe UI", 9, "bold"),
            bg="#475569", fg="white",
            activebackground="#334155", activeforeground="white",
            relief="flat", cursor="hand2",
            command=self.on_open_settings
        ).place(x=282, y=0, width=130, height=36)

        tk.Button(
            self.btn_bar, text="🛡️ Devices",
            font=("Segoe UI", 9, "bold"),
            bg="#7C3AED", fg="white",
            activebackground="#6D28D9", activeforeground="white",
            relief="flat", cursor="hand2",
            command=self.on_open_devices
        ).place(x=422, y=0, width=130, height=36)

        tk.Button(
            self.btn_bar, text="🛑 Stop",
            font=("Segoe UI", 9, "bold"),
            bg="#EF4444", fg="white",
            activebackground="#DC2626", activeforeground="white",
            relief="flat", cursor="hand2",
            command=self.on_close
        ).place(x=562, y=0, width=130, height=36)

        # Initial layout of live widgets
        self.layout_live_widgets(show_banner=False)

        # ── SHUTDOWN / AUTO-BACKUP SCREEN ────────────────────────────
        self.shutdown_frame = tk.Frame(root, bg="#F8FAFC")

        tk.Label(self.shutdown_frame, text="SAVING BACKUP & STOPPING SERVER",
                 font=("Segoe UI", 15, "bold"), bg="#F8FAFC", fg="#0F172A"
        ).place(relx=0.5, rely=0.30, anchor="center")

        self.shutdown_status_lbl = tk.Label(
            self.shutdown_frame,
            text="Performing automatic database & JSON backup...",
            font=("Segoe UI", 10, "bold"), bg="#F8FAFC", fg="#059669"
        )
        self.shutdown_status_lbl.place(relx=0.5, rely=0.45, anchor="center")

        tk.Label(
            self.shutdown_frame,
            text="Please wait a moment. The server will close automatically once saved.",
            font=("Segoe UI", 9), bg="#F8FAFC", fg="#64748B"
        ).place(relx=0.5, rely=0.58, anchor="center")

        shutdown_bar_bg = tk.Frame(self.shutdown_frame, bg="#E2E8F0", width=360, height=6)
        shutdown_bar_bg.place(relx=0.5, rely=0.72, anchor="center")
        self.shutdown_bar_fill = tk.Frame(shutdown_bar_bg, bg="#10B981", width=0, height=6)
        self.shutdown_bar_fill.place(x=0, y=0)
        self._s_bar_pos = 0
        self._s_bar_going_right = True

        self.root.protocol("WM_DELETE_WINDOW", self.on_close)
        try:
            self.root.update()
        except Exception:
            pass
        self._animate_bar()
        self._animate_dots()
        threading.Thread(target=self.start_backend_thread, daemon=True).start()

    def _animate_shutdown_bar(self):
        if not getattr(self, '_shutting_down', False):
            return
        w = 100
        step = 6
        if self._s_bar_going_right:
            self._s_bar_pos += step
            if self._s_bar_pos + w >= 360:
                self._s_bar_going_right = False
        else:
            self._s_bar_pos -= step
            if self._s_bar_pos <= 0:
                self._s_bar_going_right = True
        self.shutdown_bar_fill.place(x=self._s_bar_pos, y=0, width=w, height=6)
        self.root.after(25, self._animate_shutdown_bar)

    def center_window(self, width, height):
        sw = self.root.winfo_screenwidth()
        sh = self.root.winfo_screenheight()
        x = (sw - width) // 2
        y = (sh - height) // 2
        self.root.geometry(f"{width}x{height}+{x}+{y}")

    def _animate_bar(self):
        if not self._loading:
            return
        CHUNK = 110
        if self._bar_going_right:
            self._bar_pos += 6
            if self._bar_pos + CHUNK >= self._bar_width:
                self._bar_going_right = False
        else:
            self._bar_pos -= 6
            if self._bar_pos <= 0:
                self._bar_pos = 0
                self._bar_going_right = True
        self.bar_fill.place(x=self._bar_pos, y=0, width=CHUNK, height=5)
        self.root.after(16, self._animate_bar)

    def _animate_dots(self):
        if not self._loading:
            return
        dots = "." * (self._dot_count % 4)
        self.loading_label.config(text=f"Starting HTTP engine & database services{dots}")
        self._dot_count += 1
        self.root.after(350, self._animate_dots)

    def layout_live_widgets(self, show_banner=False):
        if show_banner:
            self.backup_banner.place(x=24, y=60, width=692, height=36)
            self.info_card.place(x=24, y=102, width=692, height=128)
            self.console_frame.place(x=24, y=236, width=692, height=216)
            self.console_text.place(x=4, y=26, width=684, height=182)
            self.btn_bar.place(x=24, y=458, width=692, height=44)
        else:
            self.backup_banner.place_forget()
            self.info_card.place(x=24, y=60, width=692, height=128)
            self.console_frame.place(x=24, y=194, width=692, height=258)
            self.console_text.place(x=4, y=26, width=684, height=224)
            self.btn_bar.place(x=24, y=458, width=692, height=44)

    def hide_backup_banner(self):
        self.layout_live_widgets(show_banner=False)

    def _show_live_screen(self):
        self._loading = False
        self.loading_frame.place_forget()
        self.live_frame.place(relx=0, rely=0, relwidth=1, relheight=1)
        self.root.after(1500, lambda: self.check_backup_reminder(popup=True))

    def log_event(self, text):
        from datetime import datetime
        ts = datetime.now().strftime("%H:%M:%S")
        msg = f"[{ts}] {text}"
        print(f"[Stock Module] {msg}")
        def _append():
            if hasattr(self, 'console_text'):
                try:
                    self.console_text.config(state="normal")
                    self.console_text.insert(tk.END, msg + "\n")
                    self.console_text.see(tk.END)
                    self.console_text.config(state="disabled")
                except Exception:
                    pass
        self.root.after(0, _append)

    def update_migration_status(self, text, color):
        if hasattr(self, 'migration_status_lbl'):
            self.root.after(0, lambda: self.migration_status_lbl.config(text=text, fg=color))

    def update_db_status(self, text, color):
        if hasattr(self, 'db_status'):
            self.root.after(0, lambda: self.db_status.config(text=text, fg=color))

    def update_srv_status(self, text, color):
        if hasattr(self, 'srv_status'):
            self.root.after(0, lambda: self.srv_status.config(text=text, fg=color))

    def update_tunnel_status(self, text, color):
        if hasattr(self, 'tunnel_status'):
            self.root.after(0, lambda: self.tunnel_status.config(text=text, fg=color))

    def set_tunnel_url(self, url):
        self._tunnel_url = url
        if hasattr(self, 'network_lbl') and url:
            self.root.after(0, lambda: self.network_lbl.config(text=url, fg="#0F172A"))

    def update_tunnel_box(self, title, subtext):
        if hasattr(self, 'tunnel_box_title'):
            self.root.after(0, lambda: self.tunnel_box_title.config(text=title))
        if hasattr(self, 'tunnel_box_sub'):
            self.root.after(0, lambda: self.tunnel_box_sub.config(text=subtext))

    def verify_password(self):
        pw_dialog = tk.Toplevel(self.root)
        pw_dialog.title("Admin Access Required")
        pw_dialog.geometry("320x140")
        pw_dialog.resizable(False, False)
        pw_dialog.configure(bg="#FAFAFA")
        pw_dialog.grab_set()

        self.root.update_idletasks()
        px, py = self.root.winfo_x(), self.root.winfo_y()
        pw_dialog.geometry(f"320x140+{px + 90}+{py + 100}")

        tk.Label(pw_dialog, text="🔒  Enter Admin Password",
                 font=("Segoe UI", 10, "bold"), bg="#FAFAFA", fg="#1E293B"
        ).place(x=20, y=16)

        tk.Label(pw_dialog, text="Password required to edit configuration.",
                 font=("Segoe UI", 8), bg="#FAFAFA", fg="#64748B"
        ).place(x=20, y=42)

        pw_var = tk.StringVar()
        pw_entry = tk.Entry(pw_dialog, textvariable=pw_var, show="●",
                            font=("Segoe UI", 10), relief="flat",
                            highlightthickness=1, highlightbackground="#CBD5E1",
                            bg="#FFFFFF", fg="#1E293B")
        pw_entry.place(x=20, y=68, width=200, height=30)
        pw_entry.focus()

        result = {"ok": False}

        def confirm():
            if pw_var.get() == "1947":
                result["ok"] = True
                pw_dialog.destroy()
            else:
                pw_entry.config(highlightbackground="#EF4444")
                pw_var.set("")
                tk.Label(pw_dialog, text="Incorrect password",
                         font=("Segoe UI", 8), bg="#FAFAFA", fg="#EF4444"
                ).place(x=20, y=104)

        pw_entry.bind("<Return>", lambda e: confirm())

        tk.Button(pw_dialog, text="Confirm",
                  font=("Segoe UI", 9, "bold"),
                  bg="#2563EB", fg="white",
                  activebackground="#1D4ED8", activeforeground="white",
                  relief="flat", cursor="hand2",
                  command=confirm
        ).place(x=228, y=68, width=72, height=30)

        pw_dialog.wait_window()
        return result["ok"]

    def on_change_folder(self):
        if not self.verify_password():
            return

        selected_dir = filedialog.askdirectory(
            parent=self.root,
            title="Select Folder to Store Product Media & Backups",
            initialdir=self.config.get('data_dir')
        )
        if not selected_dir:
            return

        selected_dir = os.path.abspath(selected_dir)
        if selected_dir.lower() == str(self.config.get('data_dir')).lower():
            return

        if messagebox.askyesno("Change Storage Folder", f"Switch storage location to:\n{selected_dir}\n\nRestart server now?"):
            self.config['data_dir'] = selected_dir
            save_config(self.config)
            self.restart_server()

    def on_open_folder(self):
        try:
            d = self.config.get('data_dir')
            if d and os.path.isdir(d):
                os.startfile(d)
            else:
                messagebox.showinfo("Notice", f"Folder does not exist yet:\n{d}")
        except Exception as e:
            messagebox.showerror("Error", f"Could not open folder:\n{e}")

    def on_backup_data(self):
        r"""Dedicated Multi-Module Backup Dialog - Configures and performs backup into SM_Backup."""
        current_data = self.config.get('data_dir')
        if not current_data or not os.path.exists(current_data):
            messagebox.showerror("Backup Failed", "Active data directory not found.")
            return

        default_backup_root = self.config.get('backup_root_dir')
        if not default_backup_root or not os.path.exists(os.path.splitdrive(default_backup_root)[0] + "\\"):
            if os.path.exists("D:\\"):
                default_backup_root = os.path.join("D:\\", "SM_Backup")
            else:
                default_backup_root = os.path.join(os.environ.get('USERPROFILE', 'C:\\'), "SM_Backup")

        dlg = tk.Toplevel(self.root)
        dlg.title("Backup Data")
        dlg.geometry("640x630")
        dlg.minsize(600, 590)
        dlg.resizable(True, True)
        dlg.configure(bg="#F8FAFC")
        dlg.grab_set()

        self.root.update_idletasks()
        sw = self.root.winfo_screenwidth()
        sh = self.root.winfo_screenheight()
        dlg.geometry(f"640x630+{(sw - 640) // 2}+{(sh - 630) // 2}")

        # Top Header
        top_header = tk.Frame(dlg, bg="#FFFFFF", padx=20, pady=14, highlightthickness=1, highlightbackground="#E2E8F0")
        top_header.pack(side="top", fill="x")
        tk.Label(
            top_header, text="📦 Backup Data",
            font=("Segoe UI", 13, "bold"), fg="#0F172A", bg="#FFFFFF"
        ).pack(anchor="w")

        # Bottom Footer (packed first to guarantee button visibility)
        footer = tk.Frame(dlg, bg="#FFFFFF", padx=20, pady=12, highlightthickness=1, highlightbackground="#E2E8F0")
        footer.pack(side="bottom", fill="x")

        lbl_status = tk.Label(footer, text="Ready", font=("Segoe UI", 9), fg="#64748B", bg="#FFFFFF")
        lbl_status.pack(side="left")

        btn_cancel = tk.Button(
            footer, text="Cancel", font=("Segoe UI", 9),
            bg="#F1F5F9", fg="#334155", activebackground="#E2E8F0",
            relief="flat", cursor="hand2", padx=16, pady=6,
            command=dlg.destroy
        )
        btn_cancel.pack(side="right", padx=(8, 0))

        btn_start = tk.Button(
            footer, text="📦 Start Backup", font=("Segoe UI", 9, "bold"),
            bg="#059669", fg="#FFFFFF", activebackground="#047857", activeforeground="#FFFFFF",
            relief="flat", cursor="hand2", padx=18, pady=6
        )
        btn_start.pack(side="right")

        # Middle Content Area
        content = tk.Frame(dlg, bg="#F8FAFC", padx=20, pady=12)
        content.pack(side="top", fill="both", expand=True)

        # --- SECTION 1: Backup Location ---
        loc_card = tk.Frame(content, bg="#FFFFFF", highlightthickness=1, highlightbackground="#E2E8F0", padx=16, pady=10)
        loc_card.pack(fill="x", pady=(0, 8))

        tk.Label(
            loc_card, text="Backup Root Folder:",
            font=("Segoe UI", 9, "bold"), fg="#334155", bg="#FFFFFF"
        ).pack(anchor="w")

        loc_row = tk.Frame(loc_card, bg="#FFFFFF")
        loc_row.pack(fill="x", pady=(6, 2))

        loc_var = tk.StringVar(value=default_backup_root)
        loc_entry = tk.Entry(loc_row, textvariable=loc_var, font=("Segoe UI", 9), bg="#F8FAFC", relief="solid", bd=1)
        loc_entry.pack(side="left", fill="x", expand=True, ipady=4, padx=(0, 8))

        def browse_backup_root():
            chosen = filedialog.askdirectory(
                parent=dlg,
                title="Select Backup Root Folder",
                initialdir=loc_var.get() if os.path.exists(loc_var.get()) else "D:\\"
            )
            if chosen:
                chosen = os.path.abspath(chosen)
                loc_var.set(chosen)
                refresh_existing_folders()
                update_target_preview()

        tk.Button(
            loc_row, text="📂 Browse...", font=("Segoe UI", 9),
            bg="#F1F5F9", fg="#334155", activebackground="#E2E8F0",
            relief="flat", cursor="hand2", padx=12, pady=3,
            command=browse_backup_root
        ).pack(side="right")

        # --- SECTION 2: Options ---
        mode_card = tk.Frame(content, bg="#FFFFFF", highlightthickness=1, highlightbackground="#E2E8F0", padx=16, pady=10)
        mode_card.pack(fill="x", pady=(0, 8))

        tk.Label(
            mode_card, text="Backup Options:",
            font=("Segoe UI", 9, "bold"), fg="#334155", bg="#FFFFFF"
        ).pack(anchor="w", pady=(0, 4))

        mode_var = tk.StringVar(value="new")

        radio_new = tk.Radiobutton(
            mode_card, text="Create new backup (timestamped folder)",
            variable=mode_var, value="new", font=("Segoe UI", 9, "bold"),
            fg="#0F172A", bg="#FFFFFF", activebackground="#FFFFFF",
            command=lambda: on_mode_change()
        )
        radio_new.pack(anchor="w", pady=(2, 2))

        radio_update = tk.Radiobutton(
            mode_card, text="Update existing backup folder",
            variable=mode_var, value="update", font=("Segoe UI", 9, "bold"),
            fg="#0F172A", bg="#FFFFFF", activebackground="#FFFFFF",
            command=lambda: on_mode_change()
        )
        radio_update.pack(anchor="w", pady=(2, 4))

        combo_frame = tk.Frame(mode_card, bg="#FFFFFF", padx=24)

        existing_folder_var = tk.StringVar()
        combo_folders = ttk.Combobox(
            combo_frame, textvariable=existing_folder_var,
            state="readonly", font=("Segoe UI", 9), width=50
        )
        combo_folders.pack(anchor="w", fill="x", pady=(2, 2))

        lbl_no_existing = tk.Label(
            combo_frame, text="No existing backup folders found. A new folder will be created.",
            font=("Segoe UI", 8, "italic"), fg="#D97706", bg="#FFFFFF"
        )

        def get_existing_folders():
            root_path = loc_var.get().strip()
            if not root_path or not os.path.exists(root_path):
                return []
            try:
                folders = []
                for entry in os.listdir(root_path):
                    full_p = os.path.join(root_path, entry)
                    if os.path.isdir(full_p) and os.path.abspath(full_p).lower() != os.path.abspath(current_data).lower():
                        folders.append(entry)
                folders.sort(key=lambda f: os.path.getmtime(os.path.join(root_path, f)) if os.path.exists(os.path.join(root_path, f)) else 0, reverse=True)
                return folders
            except Exception:
                return []

        def refresh_existing_folders():
            folders = get_existing_folders()
            if folders:
                combo_folders['values'] = folders
                if not existing_folder_var.get() or existing_folder_var.get() not in folders:
                    existing_folder_var.set(folders[0])
                combo_folders.pack(anchor="w", fill="x")
                lbl_no_existing.pack_forget()
            else:
                combo_folders['values'] = []
                existing_folder_var.set("")
                combo_folders.pack_forget()
                lbl_no_existing.pack(anchor="w")

        combo_folders.bind("<<ComboboxSelected>>", lambda e: update_target_preview())

        # --- SECTION 3: Backup Note (User Request) ---
        note_card = tk.Frame(content, bg="#FFFFFF", highlightthickness=1, highlightbackground="#E2E8F0", padx=16, pady=8)
        note_card.pack(fill="x", pady=(0, 8))

        tk.Label(
            note_card, text="Backup Note (Optional - saved into note.txt):",
            font=("Segoe UI", 9, "bold"), fg="#334155", bg="#FFFFFF"
        ).pack(anchor="w", pady=(0, 4))

        note_txt = tk.Text(note_card, font=("Segoe UI", 9), height=3, bg="#F8FAFC", relief="solid", bd=1, wrap="word")
        note_txt.pack(fill="x", pady=(2, 2))

        # --- SECTION 4: Target Folder Preview ---
        prev_card = tk.Frame(content, bg="#F1F5F9", highlightthickness=1, highlightbackground="#CBD5E1", padx=14, pady=8)
        prev_card.pack(fill="x", pady=(0, 8))

        tk.Label(
            prev_card, text="Target Folder & Structure:",
            font=("Segoe UI", 8, "bold"), fg="#475569", bg="#F1F5F9"
        ).pack(anchor="w")

        preview_var = tk.StringVar()
        lbl_preview = tk.Label(
            prev_card, textvariable=preview_var,
            font=("Segoe UI", 9, "bold"), fg="#059669", bg="#F1F5F9", wraplength=560, justify="left"
        )
        lbl_preview.pack(anchor="w", pady=(2, 2))

        tk.Label(
            prev_card, text="📁 Subfolders: \\Stock_Module (DB + Media)  |  \\Exempted_Stock (DB + Media)  |  note.txt",
            font=("Segoe UI", 8), fg="#64748B", bg="#F1F5F9"
        ).pack(anchor="w")

        initial_ts = datetime.now().strftime("%d-%m-%Y_%I-%M-%S_%p")

        def update_target_preview():
            root_path = loc_var.get().strip()
            mode = mode_var.get()
            if mode == "new":
                target = os.path.join(root_path, initial_ts)
            else:
                sel = existing_folder_var.get().strip()
                if sel:
                    target = os.path.join(root_path, sel)
                else:
                    target = os.path.join(root_path, initial_ts)
            preview_var.set(target)

        def on_mode_change():
            mode = mode_var.get()
            if mode == "update":
                combo_frame.pack(fill="x", pady=(2, 4))
                refresh_existing_folders()
            else:
                combo_frame.pack_forget()
            update_target_preview()

        refresh_existing_folders()
        combo_frame.pack_forget()
        update_target_preview()

        # --- SECTION 5: Live Progress Bar ---
        prog_card = tk.Frame(content, bg="#FFFFFF", highlightthickness=1, highlightbackground="#E2E8F0", padx=16, pady=8)
        prog_card.pack(fill="x")

        prog_title_row = tk.Frame(prog_card, bg="#FFFFFF")
        prog_title_row.pack(fill="x")
        tk.Label(
            prog_title_row, text="Backup Progress:",
            font=("Segoe UI", 8, "bold"), fg="#475569", bg="#FFFFFF"
        ).pack(side="left")

        lbl_prog_detail = tk.Label(
            prog_title_row, text="Idle",
            font=("Segoe UI", 8), fg="#64748B", bg="#FFFFFF"
        )
        lbl_prog_detail.pack(side="right")

        progress_bar = ttk.Progressbar(prog_card, orient="horizontal", mode="determinate", maximum=100)
        progress_bar.pack(fill="x", pady=(4, 2))

        def start_backup_process():
            backup_root = loc_var.get().strip()
            if not backup_root:
                messagebox.showerror("Invalid Location", "Please specify a backup root folder.", parent=dlg)
                return

            if os.path.abspath(backup_root).lower() == os.path.abspath(current_data).lower():
                messagebox.showwarning("Invalid Destination", "Cannot backup into the active data folder itself.", parent=dlg)
                return

            mode = mode_var.get()
            if mode == "new":
                target_folder_name = datetime.now().strftime("%d-%m-%Y_%I-%M-%S_%p")
                target_root = os.path.join(backup_root, target_folder_name)
            else:
                sel = existing_folder_var.get().strip()
                if sel:
                    target_root = os.path.join(backup_root, sel)
                else:
                    target_folder_name = datetime.now().strftime("%d-%m-%Y_%I-%M-%S_%p")
                    target_root = os.path.join(backup_root, target_folder_name)

            if os.path.abspath(target_root).lower() == os.path.abspath(current_data).lower():
                messagebox.showwarning("Invalid Destination", "Cannot overwrite the active data folder.", parent=dlg)
                return

            user_notes = note_txt.get("1.0", "end-1c").strip()

            btn_start.config(state="disabled", bg="#9CA3AF", cursor="arrow")
            btn_cancel.config(state="disabled")
            lbl_status.config(text="Backing up...", fg="#2563EB")
            progress_bar['value'] = 0
            dlg.update_idletasks()

            def run_worker():
                try:
                    now_iso = datetime.now().isoformat()
                    save_config({'backup_root_dir': backup_root, 'last_backup_time': now_iso})
                    self.config['backup_root_dir'] = backup_root
                    self.config['last_backup_time'] = now_iso

                    def on_progress(pct, text):
                        dlg.after(0, lambda: [progress_bar.config(value=pct), lbl_prog_detail.config(text=text)])

                    ok, msg = perform_full_dedicated_backup(
                        target_root,
                        note_text=user_notes,
                        config=self.config,
                        progress_callback=on_progress
                    )

                    if not ok:
                        raise RuntimeError(msg)

                    dlg.after(0, lambda: [progress_bar.config(value=100), lbl_prog_detail.config(text="Completed Successfully!", fg="#059669")])

                    def on_done():
                        dlg.destroy()
                        self.hide_backup_banner()
                        if messagebox.askyesno(
                            "Backup Complete",
                            f"✅ Full Multi-Module Backup Completed Successfully!\n\n"
                            f"📁 Target Folder:\n{target_root}\n\n"
                            f"• Stock_Module (PostgreSQL + JSON + Media)\n"
                            f"• Exempted_Stock (PostgreSQL + JSON + Media)\n"
                            f"• note.txt\n\n"
                            f"Would you like to open this backup folder now?",
                            parent=self.root
                        ):
                            try:
                                os.startfile(target_root)
                            except Exception:
                                pass

                    dlg.after(500, on_done)

                except Exception as e:
                    def on_err(err_msg):
                        btn_start.config(state="normal", bg="#059669", cursor="hand2")
                        btn_cancel.config(state="normal")
                        lbl_status.config(text="Backup failed", fg="#DC2626")
                        lbl_prog_detail.config(text="Failed", fg="#DC2626")
                        messagebox.showerror("Backup Failed", err_msg, parent=dlg)
                    dlg.after(0, lambda: on_err(str(e)))

            threading.Thread(target=run_worker, daemon=True).start()

        btn_start.config(command=start_backup_process)

    on_quick_backup = on_backup_data

    def get_last_backup_datetime(self):
        r"""Returns the datetime of the latest backup from config or checking SM_Backup."""
        latest_dt = None

        cfg_time_str = self.config.get('last_backup_time')
        if cfg_time_str:
            try:
                latest_dt = datetime.fromisoformat(cfg_time_str)
            except Exception:
                pass

        backup_root = self.config.get('backup_root_dir')
        if not backup_root or not os.path.exists(backup_root):
            if os.path.exists("D:\\SM_Backup"):
                backup_root = "D:\\SM_Backup"
            elif os.path.exists(os.path.join(os.environ.get('USERPROFILE', 'C:\\'), "SM_Backup")):
                backup_root = os.path.join(os.environ.get('USERPROFILE', 'C:\\'), "SM_Backup")

        if backup_root and os.path.exists(backup_root):
            try:
                current_data = self.config.get('data_dir', '')
                for entry in os.listdir(backup_root):
                    full_p = os.path.join(backup_root, entry)
                    if os.path.isdir(full_p) and os.path.abspath(full_p).lower() != os.path.abspath(current_data).lower():
                        mtime = os.path.getmtime(full_p)
                        f_dt = datetime.fromtimestamp(mtime)
                        if latest_dt is None or f_dt > latest_dt:
                            latest_dt = f_dt
            except Exception:
                pass

        return latest_dt

    def check_backup_reminder(self, popup=True):
        """Checks if a backup has not been taken in >= 3 days and prompts the user."""
        last_dt = self.get_last_backup_datetime()
        now = datetime.now()

        should_remind = False
        days_ago = 0

        if last_dt is None:
            current_data = self.config.get('data_dir')
            if current_data and os.path.exists(current_data):
                try:
                    data_age = (now - datetime.fromtimestamp(os.path.getctime(current_data))).days
                    if data_age >= 3:
                        should_remind = True
                        days_ago = max(data_age, 3)
                except Exception:
                    should_remind = True
                    days_ago = 3
            else:
                should_remind = True
                days_ago = 3
        else:
            diff_days = (now - last_dt).days
            if diff_days >= 3:
                should_remind = True
                days_ago = diff_days

        if should_remind:
            if hasattr(self, 'lbl_banner_msg'):
                self.lbl_banner_msg.config(
                    text=f"⚠️ You haven't taken a backup in {days_ago} days! Please backup your data."
                )
            self.layout_live_widgets(show_banner=True)

            if popup:
                today_str = now.strftime("%Y-%m-%d")
                if self.config.get('last_reminder_popup_date') != today_str:
                    self.config['last_reminder_popup_date'] = today_str
                    save_config(self.config)
                    if messagebox.askyesno(
                        "Backup Reminder",
                        f"⚠️ You haven't taken a backup in {days_ago} days!\n\n"
                        f"Regular backups protect your business against data loss and drive corruption.\n\n"
                        f"Would you like to backup your data now?",
                        parent=self.root
                    ):
                        self.on_backup_data()
        else:
            self.hide_backup_banner()

        # Re-check every 4 hours while server runs
        self.root.after(4 * 3600 * 1000, lambda: self.check_backup_reminder(popup=False))

    def _restore_media_from_backup(self, selected_dir):
        sel_p = Path(selected_dir)
        active_data_dir = self.config.get('data_dir') or get_exe_dir()
        active_p = Path(active_data_dir)
        if active_p.name.lower() in ('data', 'main_stock', 'stock_module'):
            active_ex_dir = str(active_p.parent / 'Exempted_Stock')
        else:
            active_ex_dir = os.path.join(active_data_dir, 'Exempted_Stock')

        copied_files = 0
        main_media_src = None
        for m_cand in [
            os.path.join(selected_dir, 'Stock_Module', 'media'),
            os.path.join(selected_dir, 'Main_Stock', 'media'),
            os.path.join(selected_dir, 'media'),
        ]:
            if os.path.isdir(m_cand):
                main_media_src = m_cand
                break
        if main_media_src:
            dest_m = os.path.join(active_data_dir, 'media')
            if os.path.abspath(main_media_src).lower() != os.path.abspath(dest_m).lower():
                if os.path.isdir(dest_m):
                    shutil.rmtree(dest_m, ignore_errors=True)
                os.makedirs(dest_m, exist_ok=True)
                c, _ = copy_tree_safe(main_media_src, dest_m)
                copied_files += c

        ex_media_src = None
        for em_cand in [
            os.path.join(selected_dir, 'Exempted_Stock', 'media'),
            str(sel_p.parent / 'Exempted_Stock' / 'media') if sel_p.name.lower() in ('data', 'main_stock', 'stock_module') and sel_p.parent else '',
        ]:
            if em_cand and os.path.isdir(em_cand):
                ex_media_src = em_cand
                break
        if ex_media_src:
            dest_em = os.path.join(active_ex_dir, 'media')
            if os.path.abspath(ex_media_src).lower() != os.path.abspath(dest_em).lower():
                if os.path.isdir(dest_em):
                    shutil.rmtree(dest_em, ignore_errors=True)
                os.makedirs(dest_em, exist_ok=True)
                c, _ = copy_tree_safe(ex_media_src, dest_em)
                copied_files += c
        return copied_files

    def _show_import_report(self, title, summary_text, failures):
        rpt = tk.Toplevel(self.root)
        rpt.title(title)
        rpt.geometry("680x500")
        rpt.resizable(True, True)
        rpt.configure(bg="#F8FAFC")
        rpt.grab_set()

        self.root.update_idletasks()
        px, py = self.root.winfo_x(), self.root.winfo_y()
        rpt.geometry(f"680x500+{max(0, px + 30)}+{max(0, py + 20)}")

        tk.Label(
            rpt, text=title,
            font=("Segoe UI", 12, "bold"), bg="#F8FAFC", fg="#0F172A"
        ).pack(anchor="w", padx=18, pady=(14, 4))

        tk.Label(
            rpt, text=summary_text,
            font=("Segoe UI", 9, "bold"), bg="#F8FAFC", fg="#334155", justify="left"
        ).pack(anchor="w", padx=18, pady=(0, 10))

        frame = tk.Frame(rpt, bg="#FFFFFF", bd=1, relief="solid")
        frame.pack(fill="both", expand=True, padx=18, pady=(0, 12))

        scroll_y = tk.Scrollbar(frame)
        scroll_y.pack(side="right", fill="y")

        txt = tk.Text(
            frame, wrap="word", font=("Consolas", 9),
            bg="#FFFFFF", fg="#0F172A", bd=0, padx=10, pady=8,
            yscrollcommand=scroll_y.set
        )
        txt.pack(side="left", fill="both", expand=True)
        scroll_y.config(command=txt.yview)

        lines = [summary_text, "", "=" * 68]
        if failures:
            lines.append(f"FAILED / CONFLICT ENTRIES ({len(failures)}):")
            lines.append("=" * 68)
            for idx, fail in enumerate(failures, 1):
                lines.append(
                    f"{idx}. [{fail.get('db')}] {fail.get('model')} ({fail.get('identifier')})\n"
                    f"   Reason: {fail.get('reason')}"
                )
        else:
            lines.append("✅ Zero conflicts! Every record was imported or linked cleanly.")
        report_body = "\n".join(lines)
        txt.insert("1.0", report_body)
        txt.config(state="disabled")

        btn_row = tk.Frame(rpt, bg="#F8FAFC")
        btn_row.pack(fill="x", padx=18, pady=(0, 14))

        def save_report():
            save_path = filedialog.asksaveasfilename(
                parent=rpt,
                title="Save Import Report",
                defaultextension=".txt",
                initialfile=f"import_report_{datetime.now().strftime('%Y%m%d_%H%M%S')}.txt",
                filetypes=[("Text Files", "*.txt")]
            )
            if save_path:
                with open(save_path, "w", encoding="utf-8") as f:
                    f.write(report_body)
                messagebox.showinfo("Saved", f"Report saved to:\n{save_path}", parent=rpt)

        tk.Button(
            btn_row, text="💾 Save Report (.txt)",
            font=("Segoe UI", 9, "bold"), bg="#2563EB", fg="white",
            relief="flat", cursor="hand2", padx=12, pady=6,
            command=save_report
        ).pack(side="left")

        tk.Button(
            btn_row, text="Close",
            font=("Segoe UI", 9, "bold"), bg="#475569", fg="white",
            relief="flat", cursor="hand2", padx=16, pady=6,
            command=rpt.destroy
        ).pack(side="right")

    def _show_conflict_resolver(self, conflicts, ready_new, linked_existing, identical_count=0):
        """
        Shows a fast, responsive Treeview conflict-resolution window BEFORE any database write occurs.
        Supports thousands of rows without lag or GDI limits.
        Click any row (or double-click) or use bulk buttons to toggle between Keep Main / Use Backup.
        Returns dict { conflict_key: 'main' | 'backup' } if user clicks Proceed, or None if cancelled.
        """
        result = {'resolutions': None}
        win = tk.Toplevel(self.root)
        win.title("⚠️ Resolve Merge Conflicts Before Importing")
        win.geometry("960x620")
        win.resizable(True, True)
        win.configure(bg="#F8FAFC")
        win.grab_set()

        self.root.update_idletasks()
        px, py = self.root.winfo_x(), self.root.winfo_y()
        win.geometry(f"960x620+{max(0, px - 80)}+{max(0, py - 30)}")

        tk.Label(
            win, text="⚠️ Merge Pre-Check: Resolve Conflicts Before Merging",
            font=("Segoe UI", 12, "bold"), bg="#F8FAFC", fg="#0F172A"
        ).pack(anchor="w", padx=18, pady=(14, 2))

        tk.Label(
            win,
            text=(
                f"New records ready: {ready_new}   |   "
                f"Identical (already in sync): {identical_count}   |   "
                f"Reused lookups: {linked_existing}   |   "
                f"Differing conflicts: {len(conflicts)}\n"
                "Double-click any row (or click 'Toggle Selected') to switch between Keep Main and Use Backup, then click 'Proceed with Merge'."
            ),
            font=("Segoe UI", 9), bg="#F8FAFC", fg="#334155", justify="left"
        ).pack(anchor="w", padx=18, pady=(0, 8))

        bulk_bar = tk.Frame(win, bg="#F8FAFC")
        bulk_bar.pack(fill="x", padx=18, pady=(0, 8))

        choices = {c['conflict_key']: 'main' for c in conflicts}
        conflict_map = {c['conflict_key']: c for c in conflicts}

        tree_frame = tk.Frame(win, bg="#FFFFFF", bd=1, relief="solid")
        tree_frame.pack(fill="both", expand=True, padx=18, pady=(0, 8))

        cols = ("tag", "main_val", "backup_val", "changes", "action")
        tree = ttk.Treeview(tree_frame, columns=cols, show="headings", selectmode="extended")
        tree.heading("tag", text="TAG / ITEM")
        tree.heading("main_val", text="MAIN VALUE (PostgreSQL)")
        tree.heading("backup_val", text="BACKUP VALUE")
        tree.heading("changes", text="CHANGES")
        tree.heading("action", text="CHOICE")

        tree.column("tag", width=150, anchor="w")
        tree.column("main_val", width=210, anchor="w")
        tree.column("backup_val", width=210, anchor="w")
        tree.column("changes", width=220, anchor="w")
        tree.column("action", width=120, anchor="center")

        y_scroll = ttk.Scrollbar(tree_frame, orient="vertical", command=tree.yview)
        x_scroll = ttk.Scrollbar(tree_frame, orient="horizontal", command=tree.xview)
        tree.configure(yscrollcommand=y_scroll.set, xscrollcommand=x_scroll.set)

        y_scroll.pack(side="right", fill="y")
        x_scroll.pack(side="bottom", fill="x")
        tree.pack(side="left", fill="both", expand=True)

        def action_label(val):
            return "☑ Keep Main" if val == 'main' else "☑ Use Backup"

        for c in conflicts:
            db_badge = "MAIN" if c['db'] == 'default' else "EXEMPT"
            tree.insert(
                "", "end", iid=c['conflict_key'],
                values=(
                    f"[{db_badge}] {c['tag_code']} ({c['model']})",
                    c['main_summary'],
                    c['backup_summary'],
                    c['changes'],
                    action_label('main'),
                )
            )

        # Detail panel for selected row
        detail_var = tk.StringVar(value="Select a row above to view full details.")
        detail_lbl = tk.Label(
            win, textvariable=detail_var,
            font=("Consolas", 8), bg="#EEF2FF", fg="#1E293B",
            justify="left", anchor="w", padx=10, pady=6, wraplength=900,
            bd=1, relief="solid"
        )
        detail_lbl.pack(fill="x", padx=18, pady=(0, 10))

        def on_select(_evt=None):
            sel = tree.selection()
            if not sel:
                return
            c = conflict_map.get(sel[0])
            if c:
                detail_var.set(
                    f"Tag: {c['tag_code']} ({c['model']}) | Choice: {choices[c['conflict_key']].upper()}\n"
                    f"Main:   {c['main_summary']}\n"
                    f"Backup: {c['backup_summary']}\n"
                    f"Diffs:  {c['changes']}"
                )

        def toggle_items(iids, force_val=None):
            for iid in iids:
                if iid not in choices:
                    continue
                new_val = force_val if force_val else ('backup' if choices[iid] == 'main' else 'main')
                choices[iid] = new_val
                vals = list(tree.item(iid, "values"))
                vals[4] = action_label(new_val)
                tree.item(iid, values=vals)
            on_select()

        tree.bind("<<TreeviewSelect>>", on_select)
        tree.bind("<Double-1>", lambda e: toggle_items(tree.selection()))

        tk.Button(
            bulk_bar, text="🔄 Toggle Selected",
            font=("Segoe UI", 8, "bold"), bg="#DBEAFE", fg="#1E40AF",
            relief="flat", cursor="hand2", padx=10, pady=4,
            command=lambda: toggle_items(tree.selection())
        ).pack(side="left", padx=(0, 8))

        tk.Button(
            bulk_bar, text="✓ Keep All Main",
            font=("Segoe UI", 8, "bold"), bg="#E2E8F0", fg="#0F172A",
            relief="flat", cursor="hand2", padx=10, pady=4,
            command=lambda: toggle_items(list(choices.keys()), 'main')
        ).pack(side="left", padx=(0, 8))

        tk.Button(
            bulk_bar, text="↺ Use All Backup",
            font=("Segoe UI", 8, "bold"), bg="#FEF3C7", fg="#92400E",
            relief="flat", cursor="hand2", padx=10, pady=4,
            command=lambda: toggle_items(list(choices.keys()), 'backup')
        ).pack(side="left")

        btn_row = tk.Frame(win, bg="#F8FAFC")
        btn_row.pack(fill="x", padx=18, pady=(0, 14))

        def on_cancel():
            result['resolutions'] = None
            win.destroy()

        def on_proceed():
            result['resolutions'] = choices
            win.destroy()

        tk.Button(
            btn_row, text="Cancel (Do Not Merge)",
            font=("Segoe UI", 9), bg="#E2E8F0", fg="#334155",
            relief="flat", cursor="hand2", padx=14, pady=7,
            command=on_cancel
        ).pack(side="left")

        tk.Button(
            btn_row, text="✅ Proceed with Merge",
            font=("Segoe UI", 9, "bold"), bg="#059669", fg="white",
            activebackground="#047857", activeforeground="white",
            relief="flat", cursor="hand2", padx=16, pady=7,
            command=on_proceed
        ).pack(side="right")

        self.root.wait_window(win)
        return result['resolutions']

    def _run_with_loading_modal(self, title, initial_msg, worker_fn):
        """
        Runs worker_fn(update_status) in a background thread while showing a smooth,
        non-blocking modal progress window so the GUI never lags or freezes.
        Returns (result, error).
        """
        win = tk.Toplevel(self.root)
        win.title(title)
        win.geometry("460x150")
        win.resizable(False, False)
        win.configure(bg="#F8FAFC")
        win.grab_set()
        win.protocol("WM_DELETE_WINDOW", lambda: None)

        self.root.update_idletasks()
        px, py = self.root.winfo_x(), self.root.winfo_y()
        win.geometry(f"460x150+{max(0, px + 130)}+{max(0, py + 150)}")

        tk.Label(
            win, text=title,
            font=("Segoe UI", 11, "bold"), bg="#F8FAFC", fg="#0F172A"
        ).pack(anchor="w", padx=20, pady=(18, 6))

        status_var = tk.StringVar(value=initial_msg)
        tk.Label(
            win, textvariable=status_var,
            font=("Segoe UI", 9), bg="#F8FAFC", fg="#475569", wraplength=420, justify="left"
        ).pack(anchor="w", padx=20, pady=(0, 12))

        pb = ttk.Progressbar(win, mode="indeterminate", length=420)
        pb.pack(padx=20, pady=(0, 16))
        pb.start(12)

        state = {'done': False, 'res': None, 'err': None}

        def update_status(msg):
            try:
                self.root.after(0, lambda m=msg: status_var.set(m))
            except Exception:
                pass

        def runner():
            try:
                state['res'] = worker_fn(update_status)
            except Exception as exc:
                state['err'] = exc
            finally:
                state['done'] = True

        threading.Thread(target=runner, daemon=True).start()

        def poll():
            if state['done']:
                try:
                    pb.stop()
                    win.destroy()
                except Exception:
                    pass
            else:
                win.after(80, poll)

        win.after(80, poll)
        self.root.wait_window(win)
        return state['res'], state['err']

    def on_import_data(self):
        """
        Clean 1-way backup restore into the active DATA folder:
        - Keeps the selected backup folder (e.g. D:\\SM_Backup\\<date>) 100% untouched.
        - Saves an automatic safety backup of current data first.
        - Copies SQLite (.sqlite3) or converts legacy JSON (backup_data.json) + media/
          into the active DATA folder, then restarts the server cleanly.
        """
        if not self.verify_password():
            return

        initial_dir = self.config.get('backup_root_dir') or self.config.get('data_dir') or get_exe_dir()
        if not os.path.isdir(initial_dir):
            initial_dir = get_exe_dir()

        selected_dir = filedialog.askdirectory(
            title="Select Backup Folder to Import Data From",
            initialdir=initial_dir
        )
        if not selected_dir:
            return

        # Locate Main Stock source (.sqlite3 or .json)
        main_sqlite = None
        main_json = None
        for sub in ('Stock_Module', 'Data', 'Main_Stock', ''):
            cand_dir = os.path.join(selected_dir, sub) if sub else selected_dir
            sq = os.path.join(cand_dir, 'stock_module.sqlite3')
            js = os.path.join(cand_dir, 'backup_data.json')
            if not main_sqlite and os.path.isfile(sq):
                main_sqlite = sq
            if not main_json and os.path.isfile(js) and os.path.getsize(js) > 2:
                main_json = js

        # Locate Exempted Stock source (.sqlite3 or .json)
        ex_sqlite = None
        ex_json = None
        sel_p = Path(selected_dir)
        ex_dirs = [os.path.join(selected_dir, 'Exempted_Stock'), selected_dir]
        if sel_p.name.lower() in ('data', 'main_stock', 'stock_module') and sel_p.parent:
            ex_dirs.insert(0, str(sel_p.parent / 'Exempted_Stock'))
        for ed in ex_dirs:
            sq = os.path.join(ed, 'exempted_stock.sqlite3')
            js = os.path.join(ed, 'exempted_products_backup.json')
            if not ex_sqlite and os.path.isfile(sq):
                ex_sqlite = sq
            if not ex_json and os.path.isfile(js) and os.path.getsize(js) > 2:
                ex_json = js

        if not any((main_sqlite, main_json, ex_sqlite, ex_json)):
            messagebox.showerror(
                "No Backup Found",
                f"Could not find a database (.sqlite3) or JSON backup in:\n{selected_dir}\n\n"
                "Please select a valid SM_Backup or DATA folder."
            )
            return

        active_data_dir = self.config.get('data_dir') or get_exe_dir()
        if os.path.abspath(selected_dir).lower() in (
            os.path.abspath(active_data_dir).lower(),
            os.path.abspath(str(Path(active_data_dir).parent)).lower(),
        ):
            messagebox.showinfo("Already Active", "You selected the currently active storage folder.")
            return

        if not messagebox.askyesno(
            "Confirm Import Data",
            f"Import database and images into your active storage from:\n{selected_dir}\n\n"
            "• Your backup folder on disk will remain untouched.\n"
            "• An automatic safety backup of current data will be saved first.\n"
            "• The server will restart after importing.\n\n"
            "Continue?"
        ):
            return

        def do_import(update_status):
            from config.backup_utils import backup_sqlite_file, replace_json_backup

            # 1. Safety backup of current active data first
            safety_base = self.config.get('backup_root_dir')
            if not safety_base or not os.path.isdir(safety_base):
                safety_base = active_data_dir
            safety_root = os.path.join(
                safety_base,
                f"Safety_Before_Import_{datetime.now().strftime('%Y%m%d_%H%M%S')}"
            )
            update_status("Saving safety backup of current data...")
            perform_full_dedicated_backup(
                safety_root,
                note_text="Automatic safety backup created before Import Data.",
                config=self.config
            )

            # 2. Restore Main Stock & Exempted Stock into active DATA folders
            active_p = Path(active_data_dir)
            active_ex_dir = str(active_p.parent / 'Exempted_Stock') if active_p.name.lower() in ('data', 'main_stock', 'stock_module') else os.path.join(active_data_dir, 'Exempted_Stock')
            dest_main_sq = os.path.join(active_data_dir, 'stock_module.sqlite3')
            dest_ex_sq = os.path.join(active_ex_dir, 'exempted_stock.sqlite3')

            if main_sqlite:
                update_status("Restoring Main Stock SQLite database...")
                backup_sqlite_file(main_sqlite, dest_main_sq)
            elif main_json:
                update_status("Importing Main Stock JSON backup into SQLite...")
                replace_json_backup(main_json, 'default', 'products')

            if ex_sqlite:
                update_status("Restoring Exempted Stock SQLite database...")
                backup_sqlite_file(ex_sqlite, dest_ex_sq)
            elif ex_json:
                update_status("Importing Exempted Stock JSON backup into SQLite...")
                replace_json_backup(ex_json, 'exempted_db', 'exempted_products')

            # 3. Restore media assets
            update_status("Restoring product & diamond media images...")
            media_copied = self._restore_media_from_backup(selected_dir)
            return {'safety_root': safety_root, 'media': media_copied}

        res, err = self._run_with_loading_modal(
            "📥 Importing Backup Data",
            "Preparing import...",
            do_import
        )
        if err:
            messagebox.showerror("Import Failed", f"Could not import backup:\n{err}")
            return

        self.log_event(f"Imported backup from {selected_dir} (media copied: {res['media']}) ✓")
        messagebox.showinfo(
            "Import Complete",
            f"✅ Backup imported successfully!\n\n"
            f"• Source backup kept intact: {selected_dir}\n"
            f"• Media files copied: {res['media']}\n"
            f"• Safety backup saved to: {res['safety_root']}\n\n"
            "The server will now restart to load the imported database."
        )
        self.restart_server()

    def on_open_settings(self):
        if not self.verify_password():
            return

        dlg = tk.Toplevel(self.root)
        dlg.title("Server & Database Settings")
        dlg.geometry("460x615")
        dlg.resizable(False, False)
        dlg.configure(bg="#FAFAFA")
        dlg.grab_set()

        self.root.update_idletasks()
        px, py = self.root.winfo_x(), self.root.winfo_y()
        dlg.geometry(f"460x615+{px + 20}+{py - 120}")

        tk.Label(dlg, text="⚙️  Server & Database Settings",
                 font=("Segoe UI", 11, "bold"), bg="#FAFAFA", fg="#1E293B"
        ).place(x=24, y=14)
        tk.Label(dlg, text="Configure your database, storage location, and network tunnel.",
                 font=("Segoe UI", 8), bg="#FAFAFA", fg="#64748B"
        ).place(x=24, y=36)

        # ── PostgreSQL Section ──────────────────────────────────────────
        tk.Label(dlg, text="Host / IP:", font=("Segoe UI", 8, "bold"),
                 bg="#FAFAFA", fg="#475569").place(x=24, y=62)
        host_var = tk.StringVar(value=self.config.get('db_host', '127.0.0.1'))
        tk.Entry(dlg, textvariable=host_var, font=("Segoe UI", 9), relief="flat",
                 highlightthickness=1, highlightbackground="#CBD5E1",
                 bg="#FFFFFF", fg="#1E293B").place(x=24, y=80, width=270, height=26)

        tk.Label(dlg, text="Port:", font=("Segoe UI", 8, "bold"),
                 bg="#FAFAFA", fg="#475569").place(x=306, y=62)
        port_var = tk.StringVar(value=str(self.config.get('db_port', '5432')))
        tk.Entry(dlg, textvariable=port_var, font=("Segoe UI", 9), relief="flat",
                 highlightthickness=1, highlightbackground="#CBD5E1",
                 bg="#FFFFFF", fg="#1E293B").place(x=306, y=80, width=130, height=26)

        tk.Label(dlg, text="Database Name:", font=("Segoe UI", 8, "bold"),
                 bg="#FAFAFA", fg="#475569").place(x=24, y=112)
        name_var = tk.StringVar(value=self.config.get('db_name', 'stock_module'))
        tk.Entry(dlg, textvariable=name_var, font=("Segoe UI", 9), relief="flat",
                 highlightthickness=1, highlightbackground="#CBD5E1",
                 bg="#FFFFFF", fg="#1E293B").place(x=24, y=130, width=412, height=26)

        tk.Label(dlg, text="Username:", font=("Segoe UI", 8, "bold"),
                 bg="#FAFAFA", fg="#475569").place(x=24, y=162)
        user_var = tk.StringVar(value=self.config.get('db_user', 'postgres'))
        tk.Entry(dlg, textvariable=user_var, font=("Segoe UI", 9), relief="flat",
                 highlightthickness=1, highlightbackground="#CBD5E1",
                 bg="#FFFFFF", fg="#1E293B").place(x=24, y=180, width=198, height=26)

        tk.Label(dlg, text="Password:", font=("Segoe UI", 8, "bold"),
                 bg="#FAFAFA", fg="#475569").place(x=238, y=162)
        pass_var = tk.StringVar(value=self.config.get('db_password', '1947'))
        tk.Entry(dlg, textvariable=pass_var, show="●", font=("Segoe UI", 9), relief="flat",
                 highlightthickness=1, highlightbackground="#CBD5E1",
                 bg="#FFFFFF", fg="#1E293B").place(x=238, y=180, width=198, height=26)

        # ── Storage Location Section ────────────────────────────────────
        tk.Label(dlg, text="Storage Location (Media & Backups):", font=("Segoe UI", 8, "bold"),
                 bg="#FAFAFA", fg="#475569").place(x=24, y=216)
        data_var = tk.StringVar(value=self.config.get('data_dir', ''))
        tk.Entry(dlg, textvariable=data_var, font=("Segoe UI", 9), relief="flat",
                 highlightthickness=1, highlightbackground="#CBD5E1",
                 bg="#FFFFFF", fg="#1E293B").place(x=24, y=234, width=324, height=26)

        def browse_folder():
            folder = filedialog.askdirectory(parent=dlg, title="Select Storage Folder", initialdir=data_var.get())
            if folder:
                data_var.set(os.path.abspath(folder))

        tk.Button(dlg, text="Browse", font=("Segoe UI", 8, "bold"),
                  bg="#2563EB", fg="white", activebackground="#1D4ED8", activeforeground="white",
                  relief="flat", cursor="hand2", command=browse_folder
        ).place(x=356, y=234, width=80, height=26)

        # ── Cloudflare Tunnel Token Section ─────────────────────────────
        tk.Label(dlg, text="Cloudflare Tunnel Token (Optional):", font=("Segoe UI", 8, "bold"),
                 bg="#FAFAFA", fg="#475569").place(x=24, y=270)
        token_var = tk.StringVar(value=self.config.get('cf_token', ''))
        tk.Entry(dlg, textvariable=token_var, show="●", font=("Segoe UI", 9), relief="flat",
                 highlightthickness=1, highlightbackground="#CBD5E1",
                 bg="#FFFFFF", fg="#1E293B").place(x=24, y=288, width=412, height=26)
        tk.Label(dlg, text="Leave blank to use default public domain connection.",
                 font=("Segoe UI", 7), bg="#FAFAFA", fg="#94A3B8"
         ).place(x=24, y=318)

        use_cf_var = tk.BooleanVar(value=self.config.get('enable_cloudflare', True))
        tk.Checkbutton(dlg, text="Enable Cloudflare Tunnel (Remote Access)",
                       variable=use_cf_var, font=("Segoe UI", 8, "bold"),
                       bg="#FAFAFA", fg="#0F172A", activebackground="#FAFAFA"
        ).place(x=24, y=338)

        status_lbl = tk.Label(dlg, text="", font=("Segoe UI", 8), bg="#FAFAFA")
        status_lbl.place(x=24, y=362)

        def test_and_save():
            h = host_var.get().strip()
            p = port_var.get().strip()
            n = name_var.get().strip()
            u = user_var.get().strip()
            pw = pass_var.get()
            d_dir = data_var.get().strip()
            tok = token_var.get().strip()

            if not h or not p or not n or not u:
                messagebox.showerror("Validation Error", "All database fields are required.")
                return

            if not d_dir:
                messagebox.showerror("Validation Error", "Storage directory path is required.")
                return

            status_lbl.config(text="Testing database connection...", fg="#2563EB")
            dlg.update()

            ok, msg = ensure_pg_database(h, p, u, pw, n)
            if not ok:
                status_lbl.config(text="Connection failed!", fg="#DC2626")
                messagebox.showerror("Connection Failed", f"Could not connect to PostgreSQL:\n\n{msg}\n\nPlease check host, port, user and password.")
                return

            self.config.update({
                'db_host': h,
                'db_port': p,
                'db_name': n,
                'db_user': u,
                'db_password': pw,
                'data_dir': d_dir,
                'cf_token': tok,
                'enable_cloudflare': use_cf_var.get()
            })
            save_config(self.config)
            
            env_file = os.path.join(get_exe_dir(), '.env')
            try:
                pg_url = f"postgresql://{u}:{pw}@{h}:{p}/{n}"
                import secrets as _secrets
                secret_k = os.environ.get('SECRET_KEY') or _secrets.token_urlsafe(32)
                with open(env_file, 'w', encoding='utf-8') as f:
                    f.write(f'DATABASE_URL="{pg_url}"\nSECRET_KEY="{secret_k}"\n')
            except Exception:
                pass

            messagebox.showinfo("Settings Saved", "Settings saved successfully! The server will now restart.")
            dlg.destroy()
            self.restart_server()

        tk.Button(dlg, text="💾  Save & Restart Server",
                  font=("Segoe UI", 9, "bold"),
                  bg="#059669", fg="white",
                  activebackground="#047857", activeforeground="white",
                  relief="flat", cursor="hand2",
                  command=test_and_save
        ).place(x=24, y=376, width=412, height=32)

        # ── 333 Verified HUID Recovery Section (327 Exact + 6 Sets) ──────
        tk.Frame(dlg, bg="#CBD5E1", height=1).place(x=24, y=418, width=412, height=1)

        tk.Label(dlg, text="💎  HUID Recovery (333 Verified Products)",
                 font=("Segoe UI", 9, "bold"), bg="#FAFAFA", fg="#1E293B"
        ).place(x=24, y=424)
        tk.Label(dlg, text="Restores 333 verified hallmarked HUIDs directly from Excel into PostgreSQL.",
                 font=("Segoe UI", 7), bg="#FAFAFA", fg="#64748B"
        ).place(x=24, y=442)

        bundle_dir = getattr(sys, '_MEIPASS', None)
        exe_dir = get_exe_dir()
        script_dir = os.path.dirname(os.path.abspath(__file__)) if not getattr(sys, 'frozen', False) else exe_dir
        candidate_excels = []
        if bundle_dir and os.path.exists(os.path.join(bundle_dir, "book2.xlsx")):
            candidate_excels.append(os.path.join(bundle_dir, "book2.xlsx"))
        candidate_excels.extend([
            os.path.join(exe_dir, "book2.xlsx"),
            os.path.join(script_dir, "book2.xlsx"),
            os.path.join(exe_dir, "..", "backend", "book2.xlsx"),
            r"C:\Users\INTEL\Desktop\Pratik\Jwellery Module\stock_Module\backend\book2.xlsx",
            r"C:\Users\INTEL\Downloads\book2.xlsx",
        ])
        chosen_excel = r"C:\Users\INTEL\Downloads\book2.xlsx"
        for ce in candidate_excels:
            if os.path.exists(ce):
                chosen_excel = os.path.abspath(ce)
                break
        excel_path_var = tk.StringVar(value=chosen_excel)
        tk.Entry(dlg, textvariable=excel_path_var, font=("Segoe UI", 8), relief="flat",
                 highlightthickness=1, highlightbackground="#CBD5E1",
                 bg="#FFFFFF", fg="#1E293B").place(x=24, y=462, width=324, height=24)

        def browse_excel():
            f = filedialog.askopenfilename(
                parent=dlg,
                title="Select Master Excel File (book2.xlsx)",
                filetypes=[("Excel files", "*.xlsx;*.xls"), ("All files", "*.*")],
                initialdir=os.path.dirname(excel_path_var.get()) if os.path.exists(os.path.dirname(excel_path_var.get())) else None
            )
            if f:
                excel_path_var.set(os.path.abspath(f))

        tk.Button(dlg, text="Browse", font=("Segoe UI", 8, "bold"),
                  bg="#2563EB", fg="white", activebackground="#1D4ED8", activeforeground="white",
                  relief="flat", cursor="hand2", command=browse_excel
        ).place(x=356, y=462, width=80, height=24)

        confirm_huid_var = tk.BooleanVar(value=False)

        def execute_327_huid_recovery():
            if not confirm_huid_var.get():
                messagebox.showwarning("Confirmation Required", "Please check the confirmation box below first to proceed safely.")
                return

            excel_file = excel_path_var.get().strip()
            if not os.path.exists(excel_file):
                messagebox.showerror("File Error", f"The Excel file could not be found at:\n{excel_file}")
                return

            if not messagebox.askyesno(
                "Confirm HUID Recovery (333 Products)",
                "Are you sure you want to push the 333 verified HUIDs into the database?\n\n"
                "• 327 Exact Match Products (Single, Pair, Set)\n"
                "• 6 Necklace/Pendant Sets (HUID assigned to main piece, earring kept blank)\n"
                "• Full pre-check will validate all products first. If ANY error occurs, everything stops immediately with ZERO changes.\n\n"
                "Proceed?"
            ):
                return

            try:
                import openpyxl
                from django.db import transaction
                from main_module.products.models import Product, ProductComponent
                from main_module.products.utils import increment_product_cache_version

                # 1. Parse Excel
                wb = openpyxl.load_workbook(excel_file, read_only=True, data_only=True)
                ws = wb.active

                excel_records = {}
                for row in ws.iter_rows(min_row=2, values_only=True):
                    sr = str(row[0]).strip() if row[0] is not None else ''
                    if not sr:
                        continue
                    huid1 = str(row[11]).strip() if len(row) > 11 and row[11] is not None else ''
                    huid2 = str(row[12]).strip() if len(row) > 12 and row[12] is not None else ''

                    huids = []
                    for h in [huid1, huid2]:
                        if h and h.upper() not in ('NONE', 'NULL', '-', 'NA'):
                            huids.append(h)

                    item = str(row[1]).strip() if len(row) > 1 and row[1] is not None else ''
                    pcs = row[4]
                    try:
                        pcs = int(pcs) if pcs is not None else 1
                    except Exception:
                        pcs = 1

                    if sr not in excel_records:
                        excel_records[sr] = []
                    excel_records[sr].append({
                        'item': item,
                        'pcs': pcs,
                        'huids': huids
                    })

                KNOWN_WORDS = {
                    'KUNDAN', 'MALA', 'NOT', 'WAX', 'SYMBOL', 'BABY', '14K', 'LAXMI', 'GANESH',
                    'GANESHA', 'GANESH SAR', 'GANESHA SAR', 'SAIBABA', 'SAI BABA', 'KRISHNA',
                    'KRISHA', 'SARASWATI', 'MAHAVEER', 'RAMDARBAR', 'HANUMANJI', 'RADHA', 'OM',
                    'EK OMKAR', 'ALLAH', 'BALAJI', 'DURGA', 'SHIVA', 'SHRINATHJI', 'KHANDA',
                    'SYEDANA', 'UZVEE', 'ZRP'
                }

                def clean_huid_list(raw_huids):
                    actual_huids = []
                    for h in raw_huids:
                        h_upper = h.upper().strip()
                        if h_upper in KNOWN_WORDS or any(w in h_upper for w in ['LAXMI', 'GANESH', 'BABA', 'OMKAR']):
                            continue
                        elif len(h_upper) == 6:
                            actual_huids.append(h_upper)
                    return actual_huids

                # 2. Match products in connected DB
                zero_huid_prods = []
                for p in Product.objects.prefetch_related('components').all():
                    comps = list(p.components.all())
                    has_any = any(c.huid and str(c.huid).strip() and str(c.huid).strip().upper() != 'NULL' for c in comps)
                    if not has_any:
                        zero_huid_prods.append((p, comps))

                exact_matches = []
                for p, comps in zero_huid_prods:
                    tag = str(p.tag or '').strip()
                    if not tag or tag not in excel_records:
                        continue
                    ex_rows = excel_records[tag]
                    all_raw = []
                    total_pcs = 0
                    for r in ex_rows:
                        all_raw.extend(r['huids'])
                        total_pcs += r['pcs']
                    if not all_raw:
                        continue
                    actual_h = clean_huid_list(all_raw)
                    if not actual_h:
                        continue

                    num_comps = len(comps)
                    item_title = ((p.item or '') + ' ' + (p.title or '')).lower()

                    if num_comps == 1 and len(actual_h) == 1:
                        exact_matches.append({
                            'tag': tag,
                            'product': p,
                            'comp': comps[0],
                            'huid': actual_h[0],
                            'type': 'single'
                        })
                    elif len(actual_h) == 2 and (num_comps == 2 or total_pcs == 2 or 'earring' in item_title):
                        if num_comps == 1:
                            exact_matches.append({
                                'tag': tag,
                                'product': p,
                                'comp': comps[0],
                                'huid': ", ".join(actual_h),
                                'type': 'earring_pair'
                            })
                    elif tag == '1628':
                        if num_comps >= 1:
                            exact_matches.append({
                                'tag': tag,
                                'product': p,
                                'comp': comps[0],
                                'huid': ", ".join(actual_h),
                                'type': 'set_1628'
                            })
                    elif tag in ('2230', '2686', '3217', '3221', '3225', '4243') and len(actual_h) == 1:
                        # User instructed: assign HUID specifically to the main component (necklace/pendant), leave other (earring) blank
                        target_comp = None
                        for c in comps:
                            ctype = (c.component_type or '').lower()
                            cname = (c.name or '').lower()
                            if 'necklace' in ctype or 'necklace' in cname or 'pendant' in ctype or 'pendant' in cname:
                                target_comp = c
                                break
                        if not target_comp and comps:
                            # Fallback: largest weight component is the main piece
                            target_comp = max(comps, key=lambda c: float(c.gross_weight or c.weight or 0))
                        if target_comp:
                            exact_matches.append({
                                'tag': tag,
                                'product': p,
                                'comp': target_comp,
                                'huid': actual_h[0],
                                'type': 'main_piece_set'
                            })

                # 3. PRE-CHECK VALIDATION ("first check all are possible if any error stop all")
                if not exact_matches:
                    messagebox.showinfo("No Records To Update", "No zero-HUID exact matches found in the connected database to update.")
                    return

                errors = []
                for m in exact_matches:
                    if not m['product'].id:
                        errors.append(f"Tag {m['tag']}: Product ID missing")
                    if not m['comp'].id:
                        errors.append(f"Tag {m['tag']}: Component ID missing")
                    if not m['huid'] or len(m['huid']) < 6:
                        errors.append(f"Tag {m['tag']}: Invalid HUID '{m['huid']}'")

                if errors:
                    err_msg = "\n".join(errors[:8])
                    if len(errors) > 8:
                        err_msg += f"\n... and {len(errors) - 8} more errors."
                    messagebox.showerror(
                        "Pre-Check Failed - Operation Aborted",
                        f"Pre-check failed with {len(errors)} error(s):\n\n{err_msg}\n\nOperation stopped. No changes were made to the database."
                    )
                    return

                # 4. ATOMIC DATABASE TRANSACTION
                single_count = 0
                pair_count = 0
                set_count = 0
                main_piece_set_count = 0

                with transaction.atomic():
                    for m in exact_matches:
                        comp = m['comp']
                        comp.huid = m['huid']
                        comp.save(update_fields=['huid'])
                        if m['type'] == 'single':
                            single_count += 1
                        elif m['type'] == 'earring_pair':
                            pair_count += 1
                        elif m['type'] == 'set_1628':
                            set_count += 1
                        elif m['type'] == 'main_piece_set':
                            main_piece_set_count += 1

                # 5. Increment cache version
                increment_product_cache_version()

                # Reset confirmation checkbox
                confirm_huid_var.set(False)
                on_toggle_huid_confirm()

                total_updated = len(exact_matches)
                self.log_event(f"Successfully restored {total_updated} verified HUIDs into database ✓")

                messagebox.showinfo(
                    "HUID Recovery Success",
                    f"✅ Successfully restored {total_updated} verified products into PostgreSQL!\n\n"
                    f"• {single_count} Single-piece products (1 HUID each)\n"
                    f"• {pair_count} Earring pairs (2 HUIDs each, comma-separated)\n"
                    f"• {set_count} Necklace set (Tag 1628: 3 HUIDs)\n"
                    f"• {main_piece_set_count} Sets with main piece hallmarked (Necklace/Pendant assigned, Earring blank)\n\n"
                    f"All data has been safely committed to the database."
                )
            except Exception as ex:
                messagebox.showerror("Execution Error", f"An unexpected error occurred during database update:\n{ex}\n\nTransaction rolled back. No data was altered.")

        def on_toggle_huid_confirm():
            if confirm_huid_var.get():
                huid_exec_btn.config(state="normal", bg="#7C3AED", fg="white", cursor="hand2")
            else:
                huid_exec_btn.config(state="disabled", bg="#E2E8F0", fg="#94A3B8", cursor="arrow")

        tk.Checkbutton(
            dlg, text="I confirm: Safe pre-check & push 333 verified HUIDs",
            variable=confirm_huid_var, font=("Segoe UI", 8, "bold"),
            bg="#FAFAFA", fg="#0F172A", activebackground="#FAFAFA",
            command=on_toggle_huid_confirm
        ).place(x=24, y=498)

        huid_exec_btn = tk.Button(
            dlg, text="⚡  Pre-check & Push 333 Verified HUIDs to DB",
            font=("Segoe UI", 9, "bold"),
            bg="#E2E8F0", fg="#94A3B8",
            activebackground="#6D28D9", activeforeground="white",
            relief="flat", cursor="arrow", state="disabled",
            command=execute_327_huid_recovery
        )
        huid_exec_btn.place(x=24, y=528, width=412, height=36)

    def on_open_devices(self):
        if not self.verify_password():
            return

        dlg = tk.Toplevel(self.root)
        dlg.title("Allowed Devices")
        dlg.geometry("640x475")
        dlg.resizable(False, False)
        dlg.configure(bg="#FAFAFA")
        dlg.grab_set()

        self.root.update_idletasks()
        px, py = self.root.winfo_x(), self.root.winfo_y()
        dlg.geometry(f"640x475+{max(10, px - 20)}+{max(10, py - 60)}")

        # ── Header ──────────────────────────────────────────────
        tk.Label(dlg, text="🛡️  Allowed Devices",
                 font=("Segoe UI", 12, "bold"), bg="#FAFAFA", fg="#0F172A"
        ).place(x=24, y=14)
        tk.Label(dlg, text="Only registered devices can access the server. Double-click any device to rename.",
                 font=("Segoe UI", 8), bg="#FAFAFA", fg="#64748B"
        ).place(x=24, y=38)

        # ── Table Frame with Scrollbar ─────────────────────────
        tbl_frame = tk.Frame(dlg, bg="#FFFFFF", highlightthickness=1, highlightbackground="#CBD5E1")
        tbl_frame.place(x=24, y=64, width=592, height=215)

        columns = ("name", "uuid")
        tree = ttk.Treeview(tbl_frame, columns=columns, show="headings", height=8, selectmode="browse")
        tree.heading("name", text="Device Name")
        tree.heading("uuid", text="Device UUID")
        tree.column("name", width=180, anchor="w")
        tree.column("uuid", width=380, anchor="w")

        vsb = ttk.Scrollbar(tbl_frame, orient="vertical", command=tree.yview)
        tree.configure(yscrollcommand=vsb.set)
        vsb.pack(side="right", fill="y")
        tree.pack(side="left", fill="both", expand=True)

        # Populate table from existing config
        cur_devs = self.config.get('allowed_devices', [])
        entries = extract_device_entries(cur_devs)
        for e in entries:
            if e['uuid']:
                tree.insert("", "end", values=(e['name'] or 'Unnamed Device', e['uuid']))

        # ── Table Bindings (Click to edit, Double-click to rename, Delete key to remove) ────
        def on_tree_select(event=None):
            selected = tree.selection()
            if selected:
                vals = tree.item(selected[0])['values']
                name_entry.delete(0, "end")
                name_entry.insert(0, str(vals[0]))
                uuid_entry.delete(0, "end")
                uuid_entry.insert(0, str(vals[1]))
                add_btn.config(text="💾 Update", bg="#2563EB", activebackground="#1D4ED8")

        def on_tree_double_click(event=None):
            selected = tree.selection()
            if not selected:
                return
            row = selected[0]
            vals = tree.item(row)['values']
            cur_name = str(vals[0])
            cur_uuid = str(vals[1])
            new_name = simpledialog.askstring(
                "Rename Device",
                f"Enter new name for device:\n({cur_uuid})",
                initialvalue=cur_name,
                parent=dlg
            )
            if new_name is not None:
                new_name = new_name.strip()
                tree.item(row, values=(new_name or 'Unnamed Device', cur_uuid))
                name_entry.delete(0, "end")
                name_entry.insert(0, new_name)

        def remove_selected(event=None):
            selected = tree.selection()
            if not selected:
                return
            for row in selected:
                tree.delete(row)
            name_entry.delete(0, "end")
            uuid_entry.delete(0, "end")
            add_btn.config(text="➕ Add", bg="#059669", activebackground="#047857")

        tree.bind("<<TreeviewSelect>>", on_tree_select)
        tree.bind("<Double-1>", on_tree_double_click)
        tree.bind("<Delete>", remove_selected)
        tree.bind("<BackSpace>", remove_selected)

        # ── Input Row (Add or Edit) ───────────────────────────
        add_frame = tk.Frame(dlg, bg="#FAFAFA")
        add_frame.place(x=24, y=290, width=592, height=52)

        tk.Label(add_frame, text="Device Name:", font=("Segoe UI", 8, "bold"), bg="#FAFAFA", fg="#334155").place(x=0, y=0)
        name_entry = tk.Entry(add_frame, font=("Segoe UI", 9), relief="flat", highlightthickness=1, highlightbackground="#CBD5E1")
        name_entry.place(x=0, y=20, width=170, height=26)

        tk.Label(add_frame, text="Device UUID:", font=("Segoe UI", 8, "bold"), bg="#FAFAFA", fg="#334155").place(x=180, y=0)
        uuid_entry = tk.Entry(add_frame, font=("Consolas", 9), relief="flat", highlightthickness=1, highlightbackground="#CBD5E1")
        uuid_entry.place(x=180, y=20, width=310, height=26)

        def add_or_update_device():
            dev_name = name_entry.get().strip()
            dev_uuid = uuid_entry.get().strip().lower()
            if not dev_uuid:
                messagebox.showwarning("Missing UUID", "Please enter or paste a Device UUID.", parent=dlg)
                return

            # If UUID already exists in table, update its name!
            for row in tree.get_children():
                vals = tree.item(row)['values']
                if len(vals) > 1 and str(vals[1]).lower() == dev_uuid:
                    tree.item(row, values=(dev_name or 'Unnamed Device', dev_uuid))
                    name_entry.delete(0, "end")
                    uuid_entry.delete(0, "end")
                    add_btn.config(text="➕ Add", bg="#059669", activebackground="#047857")
                    return

            tree.insert("", "end", values=(dev_name or 'Unnamed Device', dev_uuid))
            name_entry.delete(0, "end")
            uuid_entry.delete(0, "end")
            add_btn.config(text="➕ Add", bg="#059669", activebackground="#047857")

        add_btn = tk.Button(add_frame, text="➕ Add", font=("Segoe UI", 8, "bold"),
                            bg="#059669", fg="white", activebackground="#047857", activeforeground="white",
                            relief="flat", cursor="hand2", command=add_or_update_device)
        add_btn.place(x=500, y=20, width=92, height=26)

        # ── Clean Simple Helpers (Only 2 buttons: Add This PC and Remove) ──
        def add_this_pc():
            this_pc_guid = "0cdf6702-e0cc-49f6-8516-db464e60f5e8"
            for row in tree.get_children():
                vals = tree.item(row)['values']
                if len(vals) > 1 and str(vals[1]).lower() == this_pc_guid:
                    messagebox.showinfo("Already Added", "This Server PC is already in the list.", parent=dlg)
                    return
            tree.insert("", "end", values=("This Server PC", this_pc_guid))

        helper_frame = tk.Frame(dlg, bg="#FAFAFA")
        helper_frame.place(x=24, y=348, width=592, height=32)

        tk.Button(helper_frame, text="💻 Add This PC", font=("Segoe UI", 8, "bold"),
                  bg="#F1F5F9", fg="#334155", activebackground="#E2E8F0",
                  relief="flat", cursor="hand2", command=add_this_pc
        ).pack(side="left")

        tk.Button(helper_frame, text="🗑️ Remove Selected", font=("Segoe UI", 8, "bold"),
                  bg="#FFF1F2", fg="#E11D48", activebackground="#FFE4E6",
                  relief="flat", cursor="hand2", command=remove_selected
        ).pack(side="right")

        # ── Bottom Action Buttons ──────────────────────────────
        def save_devices():
            devices_list = []
            for row in tree.get_children():
                vals = tree.item(row)['values']
                name_val = str(vals[0]).strip() if len(vals) > 0 else ''
                uuid_val = str(vals[1]).strip().lower() if len(vals) > 1 else ''
                if uuid_val:
                    devices_list.append({
                        "name": name_val if name_val != 'Unnamed Device' else '',
                        "uuid": uuid_val
                    })

            self.config['allowed_devices'] = devices_list
            save_config(self.config)
            self.log_event(f"Updated allowed devices whitelist: {len(devices_list)} device(s) authorized")
            messagebox.showinfo("Saved", f"Allowed devices updated successfully!\n\n{len(devices_list)} device(s) authorized.", parent=dlg)
            dlg.destroy()

        bottom_frame = tk.Frame(dlg, bg="#FAFAFA")
        bottom_frame.place(x=24, y=410, width=592, height=38)

        tk.Button(bottom_frame, text="💾 Save Allowed Devices", font=("Segoe UI", 9, "bold"),
                  bg="#059669", fg="white", activebackground="#047857", activeforeground="white",
                  relief="flat", cursor="hand2", command=save_devices
        ).pack(side="left", fill="both", expand=True, padx=(0, 10))

        tk.Button(bottom_frame, text="Cancel", font=("Segoe UI", 9, "bold"),
                  bg="#64748B", fg="white", activebackground="#475569", activeforeground="white",
                  relief="flat", cursor="hand2", command=dlg.destroy
        ).pack(side="right", fill="y", ipadx=24)

    def on_db_settings(self):
        self.on_open_settings()

    def restart_server(self):
        self._loading = False
        if self.cf_proc:
            try:
                self.cf_proc.terminate()
            except Exception:
                pass
        if self.httpd:
            try:
                self.httpd.server_close()
            except Exception:
                pass
        kill_port(SERVER_PORT)

        try:
            clean_env = os.environ.copy()
            for pyi_var in (
                '_MEIPASS2',
                '_PYI_ARCHIVE_FILE',
                '_PYI_PARENT_PROCESS_LEVEL',
                '_PYI_SPLASH_IPC',
                'PYTHONHOME',
                'PYTHONPATH',
                'TCL_LIBRARY',
                'TK_LIBRARY',
            ):
                clean_env.pop(pyi_var, None)

            if getattr(sys, 'frozen', False):
                exe_path = sys.executable
                restart_cmd = f'ping 127.0.0.1 -n 3 >nul & start "" "{exe_path}"'
                subprocess.Popen(
                    restart_cmd, shell=True, env=clean_env,
                    creationflags=subprocess.CREATE_NO_WINDOW
                )
            else:
                script_path = os.path.abspath(__file__)
                restart_cmd = f'ping 127.0.0.1 -n 2 >nul & "{sys.executable}" "{script_path}"'
                subprocess.Popen(
                    restart_cmd, shell=True, env=clean_env,
                    creationflags=subprocess.CREATE_NO_WINDOW
                )
        except Exception as e:
            print(f"Failed to restart server: {e}")

        try:
            self.root.destroy()
        except Exception:
            pass
        os._exit(0)

        try:
            self.root.destroy()
        except Exception:
            pass
        os._exit(0)

    def start_tunnel(self):
        if not self.config.get('enable_cloudflare', True):
            self.set_tunnel_url(f"http://127.0.0.1:{SERVER_PORT}/api")
            self.update_tunnel_status("Local Only", "#059669")
            self.update_tunnel_box("Localhost Active", f"http://127.0.0.1:{SERVER_PORT}/api")
            self.log_event("Remote tunnel disabled in settings (Localhost Only)")
            return

        self.update_tunnel_status("Checking...", "#F59E0B")
        self.log_event("Checking Cloudflare Tunnel connection...")
        log_file = os.path.join(self.config.get('data_dir', get_exe_dir()), "tunnel.log")
        try:
            # 1. Check if Windows Service is already running locally (e.g. main server PC)
            import urllib.request, json
            is_cf_service_live = False
            for port in [20241, 20242]:
                try:
                    with urllib.request.urlopen(f"http://127.0.0.1:{port}/ready", timeout=1.5) as res:
                        data = json.loads(res.read().decode('utf-8'))
                        if data.get("status") == 200 or data.get("readyConnections", 0) > 0:
                            is_cf_service_live = True
                            break
                except Exception:
                    pass

            if is_cf_service_live:
                self.set_tunnel_url(CLOUDFLARE_CUSTOM_DOMAIN)
                self.update_tunnel_status("Live ✓", "#16A34A")
                self.update_tunnel_box("Bullionkart Domain Active", CLOUDFLARE_CUSTOM_DOMAIN)
                self.log_event(f"Cloudflare Service online: {CLOUDFLARE_CUSTOM_DOMAIN} ✓")
                return

            cf_path = find_cloudflared()
            if not cf_path:
                self.set_tunnel_url(CLOUDFLARE_CUSTOM_DOMAIN)
                self.update_tunnel_status("No Binary", "#EF4444")
                self.update_tunnel_box("cloudflared.exe not found", "Ensure cloudflared.exe is in apps folder")
                self.log_event("cloudflared.exe binary not found in apps folder")
                return

            token = (self.config.get('cf_token') or "").strip()
            if token:
                self.update_tunnel_status("Starting Token...", "#F59E0B")
                self.update_tunnel_box("Connecting Custom Domain...", "Using Cloudflare Token")
                self.log_event("Launching tunnel using configured Cloudflare Token...")
                cmd = [cf_path, "tunnel", "run", "--token", token]
                self.cf_proc = subprocess.Popen(
                    cmd,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.STDOUT,
                    creationflags=subprocess.CREATE_NO_WINDOW,
                    text=True,
                    bufsize=1
                )
                self.set_tunnel_url(CLOUDFLARE_CUSTOM_DOMAIN)
                self.update_tunnel_status("Live ✓", "#16A34A")
                self.update_tunnel_box("Bullionkart Domain Active", CLOUDFLARE_CUSTOM_DOMAIN)
                self.log_event(f"Bullionkart custom tunnel active: {CLOUDFLARE_CUSTOM_DOMAIN} ✓")

                def log_token_stream():
                    with open(log_file, "w", encoding="utf-8", errors="replace") as f:
                        for line in self.cf_proc.stdout:
                            f.write(line)
                            f.flush()

                threading.Thread(target=log_token_stream, daemon=True).start()
                return

            # Quick Tunnel with HTTP/2 (avoids QUIC UDP port 7844 drops on WiFi / ISP)
            self.update_tunnel_status("Starting...", "#F59E0B")
            self.update_tunnel_box("Requesting Quick Tunnel...", "Connecting over HTTP/2...")
            self.log_event("Requesting Quick Tunnel over HTTP/2...")
            cmd = [cf_path, "tunnel", "--protocol", "http2", "--url", f"http://localhost:{SERVER_PORT}"]
            self.cf_proc = subprocess.Popen(
                cmd,
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                creationflags=subprocess.CREATE_NO_WINDOW,
                text=True,
                bufsize=1
            )

            url_pattern = re.compile(r'https://[a-z0-9\-]+\.trycloudflare\.com')
            found_url = None

            with open(log_file, "w", encoding="utf-8", errors="replace") as f:
                for line in self.cf_proc.stdout:
                    f.write(line)
                    f.flush()
                    if not found_url:
                        match = url_pattern.search(line)
                        if match:
                            found_url = match.group(0)
                            full_url = f"{found_url}/api"
                            self.set_tunnel_url(full_url)
                            self.update_tunnel_status("Live ✓", "#16A34A")
                            self.update_tunnel_box("Quick Tunnel Live ✓", full_url)
                            self.log_event(f"Quick Tunnel connected: {full_url} ✓")

            if not found_url:
                self.update_tunnel_status("Error", "#EF4444")
                self.update_tunnel_box("Tunnel Connection Failed", "Click [📋 Log] for error details")
                self.log_event("Quick Tunnel connection failed or closed")

        except Exception as e:
            self.set_tunnel_url(CLOUDFLARE_CUSTOM_DOMAIN)
            self.update_tunnel_status("Error", "#EF4444")
            self.update_tunnel_box("Tunnel Launch Failed", str(e))
            self.log_event(f"Tunnel launch error: {e}")

    def update_loader_status(self, title, subtitle=""):
        def _update():
            try:
                if hasattr(self, 'loading_label'):
                    self.loading_label.config(text=title)
                if hasattr(self, 'loading_sublabel') and subtitle:
                    self.loading_sublabel.config(text=subtitle)
            except Exception:
                pass
        self.root.after(0, _update)

    def start_backend_thread(self):
        try:
            self.update_loader_status("Checking local ports & processes...", "Verifying port 1947...")
            self.log_event("Checking local server ports...")
            kill_port(SERVER_PORT)

            data_dir = self.config.get('data_dir') or get_exe_dir()
            os.environ['STOCK_DATA_DIR'] = data_dir
            os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings')

            self.update_loader_status("Initializing SQLite database...", "Loading local WAL database files...")
            self.log_event(f"Initializing SQLite databases in {data_dir}...")

            import django
            django.setup()
            from django.core.wsgi import get_wsgi_application
            application = get_wsgi_application()

            self.update_loader_status("Binding HTTP server...", f"Listening on http://127.0.0.1:{SERVER_PORT}...")

            # Switch to Live Screen IMMEDIATELY
            self.root.after(0, self._show_live_screen)

            self.update_db_status("Connected (SQLite) ✓", "#16A34A")
            self.log_event("SQLite (WAL mode) connected successfully ✓")

            # Bind WSGI HTTP server immediately
            self.httpd = make_server(
                '0.0.0.0', SERVER_PORT, application,
                server_class=ThreadedWSGIServer,
                handler_class=QuietWSGIHandler
            )
            self.update_srv_status("Live ✓", "#16A34A")
            self.log_event(f"HTTP WSGI server listening on port {SERVER_PORT} ✓")

            # Asynchronous Cloudflare tunnel
            threading.Thread(target=self.start_tunnel, daemon=True).start()

            # Asynchronous schema migration, auto-import from older PostgreSQL/JSON if empty, & owner check
            def run_async_migrations():
                try:
                    self.log_event("Verifying SQLite schema & migrations...")
                    self.update_migration_status("Syncing schema...", "#D97706")
                    from django.core.management import call_command
                    call_command('migrate', database='default', interactive=False, verbosity=0)
                    call_command('migrate', database='exempted_db', interactive=False, verbosity=0)

                    # Auto-migrate existing data if SQLite is brand new / empty (zero data loss on upgrade!)
                    from main_module.products.models import Product, DiamondProduct
                    from exempted_stock.products.models import ExemptedProduct, ExemptedDiamondProduct
                    if (
                        Product.objects.using('default').count() == 0
                        and DiamondProduct.objects.using('default').count() == 0
                    ):
                        main_json_cand = os.path.join(data_dir, 'backup_data.json')
                        if os.path.isfile(main_json_cand) and os.path.getsize(main_json_cand) > 10:
                            self.log_event("Empty SQLite detected — auto-migrating Main Stock from backup_data.json...")
                            from config.backup_utils import replace_json_backup
                            cnt = replace_json_backup(main_json_cand, 'default', 'products')
                            self.log_event(f"Auto-migrated {cnt} Main Stock records into SQLite ✓")

                    p_obj = Path(data_dir)
                    ex_dir = str(p_obj.parent / 'Exempted_Stock') if p_obj.name.lower() in ('data', 'main_stock', 'stock_module') else os.path.join(data_dir, 'Exempted_Stock')
                    if (
                        ExemptedProduct.objects.using('exempted_db').count() == 0
                        and ExemptedDiamondProduct.objects.using('exempted_db').count() == 0
                    ):
                        ex_json_cand = os.path.join(ex_dir, 'exempted_products_backup.json')
                        if os.path.isfile(ex_json_cand) and os.path.getsize(ex_json_cand) > 10:
                            self.log_event("Empty Exempted SQLite detected — auto-migrating from exempted_products_backup.json...")
                            from config.backup_utils import replace_json_backup
                            cnt_ex = replace_json_backup(ex_json_cand, 'exempted_db', 'exempted_products')
                            self.log_event(f"Auto-migrated {cnt_ex} Exempted Stock records into SQLite ✓")

                    self.log_event("Database schema up-to-date & verified ✓")
                    self.update_migration_status("Schema: Synced ✓", "#16A34A")
                except Exception as mig_err:
                    print(f"Async migration error: {mig_err}")
                    self.log_event(f"Migration note: {mig_err}")
                    self.update_migration_status("Schema: Warning", "#EF4444")

                try:
                    from main_module.products.models import ensure_default_owner
                    ensure_default_owner()
                except Exception as owner_err:
                    print(f"Owner check notice: {owner_err}")

            threading.Thread(target=run_async_migrations, daemon=True).start()

            # Serve requests forever
            self.httpd.serve_forever()

        except Exception as e:
            self.root.after(0, self._show_live_screen)
            self.update_srv_status("Error", "#DC2626")
            self.log_event(f"Server error: {e}")
            self.root.after(150, lambda msg=str(e): messagebox.showerror(
                "Server Error", f"Server encountered an error:\n{msg}"
            ))

    def on_close(self):
        if getattr(self, '_shutting_down', False):
            return
        self._shutting_down = True
        self._loading = False

        # Flush SQLite WAL journals cleanly (instant, no backup screen)
        try:
            from django.db import connections
            for alias in ('default', 'exempted_db'):
                try:
                    conn = connections[alias]
                    if conn.vendor == 'sqlite':
                        with conn.cursor() as cursor:
                            cursor.execute('PRAGMA wal_checkpoint(TRUNCATE);')
                except Exception:
                    pass
            connections.close_all()
        except Exception:
            pass

        # 1. Terminate cloudflared tunnel
        if self.cf_proc:
            try:
                self.cf_proc.terminate()
            except Exception:
                pass

        # 2. Shutdown WSGI server
        if self.httpd:
            try:
                threading.Thread(target=self.httpd.shutdown, daemon=True).start()
            except Exception:
                pass

        # 3. Free port 1947 and close immediately
        try:
            kill_port(SERVER_PORT)
        except Exception:
            pass

        self._finalize_exit()

    def _finalize_exit(self):
        try:
            self.root.destroy()
        except Exception:
            pass
        sys.exit(0)


def main():
    root = tk.Tk()
    app = ServerApp(root)

    def signal_handler(signum, frame):
        print("\n[Stock Module] Shutdown signal received. Automatically saving backup...")
        try:
            cfg = load_config()
            perform_backup(cfg.get('data_dir'), cfg, lambda m: print(f"[Stock Module] {m}"))
            print("[Stock Module] Automatic backup completed successfully. Exiting.")
        except Exception as e:
            print(f"[Stock Module] Backup error: {e}")
        kill_port(SERVER_PORT)
        try:
            root.destroy()
        except Exception:
            pass
        sys.exit(0)

    try:
        import signal
        signal.signal(signal.SIGINT, signal_handler)
        signal.signal(signal.SIGTERM, signal_handler)
    except Exception:
        pass

    root.mainloop()

if __name__ == '__main__':
    main()

