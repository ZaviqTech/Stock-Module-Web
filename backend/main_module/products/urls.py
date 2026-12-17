from django.urls import path, include
from rest_framework.routers import SimpleRouter
from .views import (
    CollectionViewSet,
    CategoryViewSet,
    BrandViewSet,
    ProductViewSet,
    LiveRatesProxyView,
    PriceSettingsView,
)
from .views_bulk import export_products_data
from .views_auth import StoreRegisterView, StaffLoginView, StaffLogoutView, StaffMeView, StaffViewSet, ZavIQSsoLoginView
from .views_billed import (
    BilledItemViewSet,
    ai_analysis_status_view,
    ai_retry_pending_view,
    nimo_query_view,
    nimo_settings_view,
    lookup_product_by_tag,
    estimate_lookup_by_tag,
    estimate_suggest_tags,
    check_tag_unique,
    check_bill_number_unique,
    check_huid_unique,
)
from .views_rates import MetalRateViewSet
from .views_diamond import DiamondProductViewSet

router = SimpleRouter()
router.register(r'collections', CollectionViewSet)
router.register(r'categories', CategoryViewSet)
router.register(r'brands', BrandViewSet)
router.register(r'products', ProductViewSet)
router.register(r'diamond-products', DiamondProductViewSet, basename='diamond-products')
router.register(r'billed', BilledItemViewSet, basename='billed')
router.register(r'staff', StaffViewSet, basename='staff')
router.register(r'rates', MetalRateViewSet, basename='rates')

urlpatterns = [
    # Explicit routes for rates
    path('rates/today/', MetalRateViewSet.as_view({'get': 'get_today_rate'}), name='rates-today'),
    path('products/rates/today/', MetalRateViewSet.as_view({'get': 'get_today_rate'}), name='products-rates-today'),
    path('rates/', MetalRateViewSet.as_view({'get': 'list', 'post': 'create'}), name='rates-list-create'),
    path('products/rates/', MetalRateViewSet.as_view({'get': 'list', 'post': 'create'}), name='products-rates-list-create'),
    path('rates/<int:pk>/', MetalRateViewSet.as_view({'get': 'retrieve', 'put': 'update', 'patch': 'partial_update', 'delete': 'destroy'}), name='rates-detail'),
    path('products/rates/<int:pk>/', MetalRateViewSet.as_view({'get': 'retrieve', 'put': 'update', 'patch': 'partial_update', 'delete': 'destroy'}), name='products-rates-detail'),

    # Explicit routes for products (must be above router to avoid detail slug collisions)
    path('products/filter-options/', ProductViewSet.as_view({'get': 'filter_options'}), name='products-filter-options'),
    path('filter-options/', ProductViewSet.as_view({'get': 'filter_options'}), name='filter-options-alias'),
    path('products/purity-counts/', ProductViewSet.as_view({'get': 'purity_counts_api'}), name='products-purity-counts'),
    path('purity-counts/', ProductViewSet.as_view({'get': 'purity_counts_api'}), name='purity-counts-alias'),
    path('products/check-tag/', check_tag_unique, name='products-check-tag'),
    path('products/check-huid/', check_huid_unique, name='products-check-huid'),

    # Billed helper endpoints
    path('billed/lookup/', lookup_product_by_tag, name='billed-lookup-tag'),
    path('products/billed/lookup/', lookup_product_by_tag, name='products-billed-lookup-tag'),
    path('estimate/lookup/', estimate_lookup_by_tag, name='estimate-lookup-tag'),
    path('products/estimate/lookup/', estimate_lookup_by_tag, name='products-estimate-lookup-tag'),
    path('estimate/suggest/', estimate_suggest_tags, name='estimate-suggest-tags'),
    path('products/estimate/suggest/', estimate_suggest_tags, name='products-estimate-suggest-tags'),
    path('billed/check-number/', check_bill_number_unique, name='billed-check-number'),
    path('products/billed/check-number/', check_bill_number_unique, name='products-billed-check-number'),

    # Authentication endpoints
    path('auth/register/', StoreRegisterView.as_view(), name='store-register'),
    path('auth/sso/', ZavIQSsoLoginView.as_view(), name='zaviq-sso'),
    path('auth/login/', StaffLoginView.as_view(), name='staff-login'),
    path('auth/logout/', StaffLogoutView.as_view(), name='staff-logout'),
    path('auth/me/', StaffMeView.as_view(), name='staff-me'),

    # Live Rates & Settings
    path('live-rates/', LiveRatesProxyView.as_view(), name='live-rates'),
    path('price-settings/', PriceSettingsView.as_view(), name='price-settings'),

    # Export Data endpoints (supports both direct and /products/ prefix)
    path('export/', export_products_data, name='products-export'),
    path('products/export/', export_products_data, name='products-export-alias'),

    # AI Design Analysis Pipeline & Nimo Chatbot
    path('ai/status/', ai_analysis_status_view, name='ai-analysis-status'),
    path('ai/retry-pending/', ai_retry_pending_view, name='ai-retry-pending'),
    path('ai/nimo/query/', nimo_query_view, name='nimo-query'),
    path('ai/nimo/settings/', nimo_settings_view, name='nimo-settings'),

    path('', include(router.urls)),
]
