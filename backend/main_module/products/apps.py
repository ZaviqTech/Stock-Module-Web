import os
import sys
from django.apps import AppConfig


class ProductsConfig(AppConfig):
    name = 'main_module.products'
    label = 'products'

    def ready(self):
        # Skip background scheduler during management commands like check/makemigrations/migrate
        if any(cmd in sys.argv for cmd in ('makemigrations', 'migrate', 'collectstatic', 'check')):
            return
        if os.environ.get('DISABLE_AI_SCHEDULER') == '1':
            return
        # AI background retry scheduler disabled for now (kept in place for later activation)
        # try:
        #     from ai import start_background_retry_scheduler
        #     start_background_retry_scheduler()
        # except Exception:
        #     pass
