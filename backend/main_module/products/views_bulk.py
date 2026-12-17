import io
import json
import csv
import datetime
import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from django.http import HttpResponse
from django.views.decorators.csrf import csrf_exempt
from django.db.models import F, Case, When, BigIntegerField
from django.db.models.functions import Length, Cast

from .models import Product

# ============================================================================
# API: EXPORT PRODUCTS (XLSX, CSV, JSON)
# ============================================================================

@csrf_exempt
def export_products_data(request):
    """
    Exports all products and components to Excel (.xlsx), CSV, or JSON.
    Layout matches pratik.xlsx structure: SR.NO, ITEM, PUR, TAG, PCS, GWT, NWT, STN, MKG, %, HUID, BILL...
    """
    export_format = request.GET.get('export_format') or request.GET.get('format', 'xlsx').lower()
    products = Product.objects.prefetch_related(
        'components', 'components__stones', 'category', 'collections'
    ).annotate(
        tag_num=Case(
            When(tag__regex=r'^\d+$', then=Cast('tag', output_field=BigIntegerField())),
            default=None
        )
    ).order_by(
        F('tag_num').asc(nulls_last=True),
        Length('tag').asc(nulls_last=True),
        F('tag').asc(nulls_last=True),
        F('id').asc()
    )

    now_tag = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")

    if export_format == 'json':
        data = []
        for p in products:
            data.append({
                'id': p.id,
                'sku': p.sku,
                'title': p.title,
                'tag': p.tag,
                'bill': p.bill,
                'category': p.category.name if p.category else '',
                'collections': [c.name for c in p.collections.all()],
                'gross_weight': float(p.gross_weight or 0),
                'weight': float(p.weight or 0),
                'addon_price': float(p.addon_price or 0),
                'availability_status': p.availability_status,
                'availability_in_stock': p.availability_in_stock,
                'images': p.images or [],
                'primary_image_url': p.primary_image_url or '',
                'image_metadata': p.image_metadata or {},
                'components': [
                    {
                        'name': c.name,
                        'component_type': c.component_type,
                        'metal_type': c.metal_type,
                        'purity': c.purity,
                        'huid': c.huid,
                        'gross_weight': float(c.gross_weight or 0),
                        'weight': float(c.weight or 0),
                        'making_charge_type': c.making_charge_type,
                        'making_charge_percent': float(c.making_charge_percent or 0),
                        'addon_price': float(c.addon_price or 0),
                    }
                    for c in p.components.all()
                ],
                'created_at': p.created_at.isoformat() if p.created_at else None,
            })
        response = HttpResponse(json.dumps(data, indent=2), content_type='application/json')
        response['Content-Disposition'] = f'attachment; filename="Stock_Inventory_Export_{now_tag}.json"'
        return response

    headers = [
        "SR.NO", "ITEM", "PUR", "TAG", "PCS", "GWT", "NWT", "STN", "MKG", "%", "HUID", "BILL", "CATEGORY", "COLLECTION", "STOCK", "DATE", "PHOTO"
    ]

    rows = []
    for p in products:
        comps = list(p.components.all().order_by('id'))
        date_str = p.created_at.strftime('%Y-%m-%d') if p.created_at else ''
        cat_str = p.category.name if p.category else ''
        col_str = ', '.join([c.name for c in p.collections.all()])
        photo_urls = ', '.join(p.images) if p.images else (p.primary_image_url or '')

        if comps:
            for idx, c in enumerate(comps):
                gw = float(c.gross_weight or 0)
                nw = float(c.weight or 0)
                stn = round(gw - nw, 3) if gw > nw else 0
                mkg_val = float(c.addon_price or 0) if c.making_charge_type == 'flat' else ''
                pct_val = f"{float(c.making_charge_percent or 0)}%" if c.making_charge_type == 'percent' else ''

                rows.append([
                    p.sku or str(p.id),
                    c.name or p.title,
                    c.purity or p.purity or '22K',
                    p.tag or '',
                    len(comps),
                    gw if gw > 0 else '',
                    nw if nw > 0 else '',
                    stn if stn > 0 else '',
                    mkg_val,
                    pct_val,
                    c.huid or '',
                    p.bill if (idx == 0 and p.bill) else (0 if idx == 0 and p.bill == 0 else ''),
                    cat_str,
                    col_str,
                    p.availability_in_stock,
                    date_str,
                    photo_urls if idx == 0 else ''
                ])
        else:
            gw = float(p.gross_weight or 0)
            nw = float(p.weight or 0)
            stn = round(gw - nw, 3) if gw > nw else 0
            rows.append([
                p.sku or str(p.id),
                p.title,
                p.purity or '22K',
                p.tag or '',
                1,
                gw if gw > 0 else '',
                nw if nw > 0 else '',
                stn if stn > 0 else '',
                float(p.addon_price or 0) if p.addon_price else '',
                '',
                '',
                p.bill if p.bill is not None else 0,
                cat_str,
                col_str,
                p.availability_in_stock,
                date_str,
                photo_urls
            ])

    if export_format == 'csv':
        output = io.StringIO()
        writer = csv.writer(output)
        writer.writerow(headers)
        for r in rows:
            writer.writerow(r)
        response = HttpResponse(output.getvalue(), content_type='text/csv; charset=utf-8')
        response['Content-Disposition'] = f'attachment; filename="Stock_Inventory_Export_{now_tag}.csv"'
        return response

    # Excel export (.xlsx)
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Stock Inventory"

    header_fill = PatternFill(start_color="1E293B", end_color="1E293B", fill_type="solid")
    header_font = Font(name="Segoe UI", size=10, bold=True, color="FFFFFF")
    thin_border = Border(
        left=Side(style='thin', color='E2E8F0'),
        right=Side(style='thin', color='E2E8F0'),
        top=Side(style='thin', color='E2E8F0'),
        bottom=Side(style='thin', color='E2E8F0')
    )

    ws.append(headers)
    for col_idx in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center")

    for row_data in rows:
        ws.append(row_data)

    for row in ws.iter_rows(min_row=2, max_row=len(rows) + 1):
        for cell in row:
            cell.border = thin_border
            cell.font = Font(name="Segoe UI", size=9)

    for col in ws.columns:
        max_len = max(len(str(cell.value or '')) for cell in col)
        col_letter = openpyxl.utils.get_column_letter(col[0].column)
        ws.column_dimensions[col_letter].width = max(max_len + 4, 12)

    buffer = io.BytesIO()
    wb.save(buffer)
    buffer.seek(0)

    response = HttpResponse(
        buffer.getvalue(),
        content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    )
    response['Content-Disposition'] = f'attachment; filename="Stock_Inventory_Export_{now_tag}.xlsx"'
    return response
