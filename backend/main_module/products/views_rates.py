from datetime import date, timedelta
from decimal import Decimal
from rest_framework import viewsets, status
from rest_framework.decorators import action
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from .models import DailyMetalRate
from .serializers import DailyMetalRateSerializer

class MetalRateViewSet(viewsets.ModelViewSet):
    """
    CRUD API for daily metal rates (24K, 22K, 18K, 20K).
    """
    queryset = DailyMetalRate.objects.all().order_by('-rate_date', '-created_at')
    serializer_class = DailyMetalRateSerializer
    permission_classes = [AllowAny]
    pagination_class = None  # Return all historical rates cleanly for table view

    def list(self, request, *args, **kwargs):
        records = sorted(
            DailyMetalRate.objects.all(),
            key=lambda r: (r.rate_date or date.min, r.id),
            reverse=True,
        )
        serializer = self.get_serializer(records, many=True)
        return Response(serializer.data)

    @action(detail=False, methods=['get'], url_path='today')
    def get_today_rate(self, request):
        from django.utils import timezone
        today = timezone.localdate()
        sys_today = date.today()
        today_strs = {today.isoformat(), sys_today.isoformat()}
        rate_obj = None
        for r in sorted(DailyMetalRate.objects.all(), key=lambda x: x.id, reverse=True):
            r_str = r.rate_date.isoformat() if hasattr(r.rate_date, 'isoformat') else str(r.rate_date or '')[:10]
            if r_str in today_strs:
                rate_obj = r
                break
        if rate_obj:
            data = DailyMetalRateSerializer(rate_obj).data
            data['is_today'] = True
            return Response({'success': True, 'data': data})
        
        # When today has no rate (or was deleted), return None so UI shows '+ Enter Rate'
        return Response({'success': True, 'data': None, 'is_today': False})

    @action(detail=False, methods=['get'], url_path='chart')
    def chart_data(self, request):
        """
        Returns time-series rates ordered chronologically (ascending) for charting,
        with computed metrics (High, Low, Average, Period Change).
        Query params:
          - timeframe: '1D', '1W', '1M', '3M', '6M', '1Y', 'ALL' (default '1M')
          - start_date, end_date (optional)
        """
        timeframe = request.query_params.get('timeframe', '1M').upper()
        start_date_str = request.query_params.get('start_date')
        end_date_str = request.query_params.get('end_date')

        all_records = sorted(DailyMetalRate.objects.all(), key=lambda r: r.rate_date)
        records = all_records

        if start_date_str and end_date_str:
            sd = date.fromisoformat(start_date_str)
            ed = date.fromisoformat(end_date_str)
            records = [r for r in all_records if sd <= r.rate_date <= ed]
        elif timeframe == '1D':
            cutoff = date.today() - timedelta(days=2)
            records = [r for r in all_records if r.rate_date >= cutoff]
        elif timeframe == '1W':
            cutoff = date.today() - timedelta(days=7)
            records = [r for r in all_records if r.rate_date >= cutoff]
        elif timeframe == '1M':
            cutoff = date.today() - timedelta(days=30)
            records = [r for r in all_records if r.rate_date >= cutoff]
        elif timeframe == '3M':
            cutoff = date.today() - timedelta(days=90)
            records = [r for r in all_records if r.rate_date >= cutoff]
        elif timeframe == '6M':
            cutoff = date.today() - timedelta(days=180)
            records = [r for r in all_records if r.rate_date >= cutoff]
        elif timeframe == '1Y':
            cutoff = date.today() - timedelta(days=365)
            records = [r for r in all_records if r.rate_date >= cutoff]

        if not records:
            records = all_records

        data_points = []
        for r in records:
            data_points.append({
                'id': r.id,
                'date': r.rate_date.isoformat(),
                'rate_24k': float(r.rate_24k or 0),
                'rate_22k': float(r.rate_22k or 0),
                'rate_18k': float(r.rate_18k or 0),
                'notes': r.notes or '',
            })

        def compute_stats(key):
            vals = [(dp[key], dp['date']) for dp in data_points if dp.get(key, 0) > 0]
            if not vals:
                return {
                    'current': 0, 'previous': 0, 'change': 0, 'change_percent': 0,
                    'high': 0, 'high_date': None, 'low': 0, 'low_date': None, 'avg': 0
                }
            nums = [v[0] for v in vals]
            current = nums[-1]
            prev = nums[-2] if len(nums) > 1 else nums[-1]
            change = current - prev
            change_pct = ((change / prev) * 100) if prev > 0 else 0
            high_val, high_d = max(vals, key=lambda x: x[0])
            low_val, low_d = min(vals, key=lambda x: x[0])
            avg_val = sum(nums) / len(nums)

            # Also compute period change (first to last)
            first_val = nums[0]
            period_change = current - first_val
            period_change_pct = ((period_change / first_val) * 100) if first_val > 0 else 0

            return {
                'current': round(current, 2),
                'previous': round(prev, 2),
                'change': round(change, 2),
                'change_percent': round(change_pct, 2),
                'period_change': round(period_change, 2),
                'period_change_percent': round(period_change_pct, 2),
                'high': round(high_val, 2),
                'high_date': high_d,
                'low': round(low_val, 2),
                'low_date': low_d,
                'avg': round(avg_val, 2),
            }

        stats = {
            'rate_24k': compute_stats('rate_24k'),
            'rate_22k': compute_stats('rate_22k'),
            'rate_18k': compute_stats('rate_18k'),
        }

        return Response({
            'success': True,
            'timeframe': timeframe,
            'count': len(data_points),
            'data': data_points,
            'stats': stats,
        })

    def create(self, request, *args, **kwargs):
        data = request.data.copy()
        rate_date_val = data.get('rate_date')
        if not rate_date_val or not str(rate_date_val).strip():
            rate_date_val = date.today().isoformat()
        else:
            rate_date_val = str(rate_date_val).strip()

        try:
            def _parse_rate(raw):
                val = Decimal(str(raw if raw not in (None, '') else 0))
                if not val.is_finite():
                    raise ValueError('Rate must be a finite number')
                if val < 0 or val > Decimal('99999999.99'):
                    raise ValueError('Rate must be between 0 and 99,999,999.99')
                return val.quantize(Decimal('0.01'))

            rate_24k = _parse_rate(data.get('rate_24k'))
            rate_22k = _parse_rate(data.get('rate_22k'))
            rate_18k = _parse_rate(data.get('rate_18k'))
        except Exception as e:
            return Response({'success': False, 'error': f'Invalid rate values: {e}'}, status=status.HTTP_400_BAD_REQUEST)

        if rate_24k == 0 and rate_22k == 0 and rate_18k == 0:
            return Response({'success': False, 'error': 'Please enter at least one rate greater than 0.'}, status=status.HTTP_400_BAD_REQUEST)
        if rate_24k > 0 and rate_22k > 0 and rate_22k >= rate_24k:
            return Response({'success': False, 'error': '22K rate must be lower than 24K rate.'}, status=status.HTTP_400_BAD_REQUEST)
        if rate_18k > 0 and rate_22k > 0 and rate_18k >= rate_22k:
            return Response({'success': False, 'error': '18K rate must be lower than 22K and 24K rates.'}, status=status.HTTP_400_BAD_REQUEST)
        if rate_18k > 0 and rate_24k > 0 and rate_18k >= rate_24k:
            return Response({'success': False, 'error': '18K rate must be lower than 24K rate.'}, status=status.HTTP_400_BAD_REQUEST)

        notes = str(data.get('notes') or '').strip()

        defaults = {
            'rate_24k': rate_24k,
            'rate_22k': rate_22k,
            'rate_18k': rate_18k,
            'rate_20k': None,
            'notes': notes,
        }

        try:
            target_date = date.fromisoformat(rate_date_val)
        except ValueError:
            return Response({'success': False, 'error': 'Invalid rate_date format (expected YYYY-MM-DD).'}, status=status.HTTP_400_BAD_REQUEST)

        target_iso = target_date.isoformat()
        existing = None
        for r in sorted(DailyMetalRate.objects.all(), key=lambda x: x.id, reverse=True):
            r_str = r.rate_date.isoformat() if hasattr(r.rate_date, 'isoformat') else str(r.rate_date or '')[:10]
            if r_str == target_iso:
                existing = r
                break

        if existing:
            for k, v in defaults.items():
                setattr(existing, k, v)
            existing.save()
            instance, created = existing, False
        else:
            instance = DailyMetalRate.objects.create(rate_date=target_date, **defaults)
            created = True

        serializer = self.get_serializer(instance)
        return Response({
            'success': True,
            'message': 'Rate created' if created else 'Rate updated',
            'data': serializer.data
        }, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)
