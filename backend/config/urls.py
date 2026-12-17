from django.contrib import admin
from django.urls import path, include
from django.http import HttpResponse, JsonResponse
from main_module.products.views import LiveRatesProxyView, PriceSettingsView

from config.version import get_version_info, is_version_compatible

def ping_view(request):
    if request.method == 'OPTIONS':
        resp = HttpResponse()
        resp['Access-Control-Allow-Origin'] = request.headers.get('Origin', '*')
        resp['Access-Control-Allow-Methods'] = 'GET, OPTIONS'
        resp['Access-Control-Allow-Headers'] = '*'
        resp['Access-Control-Allow-Credentials'] = 'true'
        return resp

    server_ver, min_app_ver = get_version_info()
    client_app_ver = request.META.get('HTTP_X_APP_VERSION') or request.headers.get('X-App-Version', '')
    compatible = True
    if client_app_ver:
        compatible = is_version_compatible(client_app_ver, min_app_ver)
    
    resp = JsonResponse({
        "status": "ok",
        "message": "Stock Module API Server is active",
        "server_version": server_ver,
        "min_app_version": min_app_ver,
        "compatible": compatible,
    })
    resp['X-Server-Version'] = server_ver
    resp['X-Min-App-Version'] = min_app_ver
    resp['Access-Control-Allow-Origin'] = request.headers.get('Origin', '*')
    resp['Access-Control-Allow-Credentials'] = 'true'
    return resp

def version_view(request):
    server_ver, min_app_ver = get_version_info()
    resp = JsonResponse({
        "server_version": server_ver,
        "min_app_version": min_app_ver,
    })
    resp['X-Server-Version'] = server_ver
    resp['X-Min-App-Version'] = min_app_ver
    return resp

def get_uuid_view(request):
    import os
    html_candidates = [
        os.path.join(os.path.dirname(__file__), '..', '..', 'apps', 'get_device_uuid.html'),
        os.path.join(os.getcwd(), 'apps', 'get_device_uuid.html'),
    ]
    for p in html_candidates:
        if os.path.isfile(p):
            with open(p, 'r', encoding='utf-8') as f:
                return HttpResponse(f.read(), content_type='text/html; charset=utf-8')
    return HttpResponse("<h3>Device UUID Finder</h3><p>Open this page on your client device.</p>", content_type='text/html')

def root_view(request):
    return JsonResponse({"status": "ok", "service": "Stock & Products API System"})

urlpatterns = [
    path('', root_view, name='root'),
    path('api/ping/', ping_view, name='ping'),
    path('api/version/', version_view, name='version'),
    path('api/get-uuid/', get_uuid_view, name='get_uuid'),
    path('admin/', admin.site.urls),

    # Main Jewelry Stock Module APIs
    path('api/products/', include('main_module.products.urls')),
    path('api/main/', include('main_module.products.urls')),
    path('api/', include('main_module.products.urls')),

    # Compatibility aliases for admin frontend
    path('api/admin_panel/', include('main_module.products.urls')),
    path('api/vault/live-rates/', LiveRatesProxyView.as_view(), name='vault_live_rates_alias'),
    path('api/vault/price-settings/', PriceSettingsView.as_view(), name='vault_price_settings_alias'),
]

from django.conf import settings
from django.conf.urls.static import static
from django.urls import re_path
from django.views.static import serve

urlpatterns += [
    re_path(r'^media/(?P<path>.*)$', serve, {'document_root': settings.MEDIA_ROOT}),
]
