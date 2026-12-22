"""
Endpoints for a person's connected AI model and its buy/sell chances.

    GET    /api/users/model/            the connection (never the key) and the providers on offer
    PUT    /api/users/model/            connect or change a model
    DELETE /api/users/model/            disconnect
    POST   /api/users/model/test/       send the model one short message
    GET    /api/users/signals/          the latest stored answer for a symbol (asks nothing)
    POST   /api/users/signals/          ask the model about a symbol
"""
from django.core.cache import cache
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from .model_connection import ModelConnectionError, offered_providers, save_connection
from .models import ModelConnection
from .signals import (
    DEFAULT_HORIZON, HORIZONS, SignalError, generate_signal, latest_signal, resolve_signals, check_connection,
    track_record,
)
from .views import get_user

# One person may ask their model this many times an hour. It is their own key,
# but each question also costs this server a price-history lookup.
ASKS_PER_HOUR = 60


def _refuse(error, http_status=status.HTTP_400_BAD_REQUEST):
    code = getattr(error, 'code', 'invalid')
    return Response({'error': str(error), 'code': code}, status=http_status)


class ModelConnectionView(APIView):
    def _body(self, user):
        connection = ModelConnection.objects.filter(user=user).first()
        return {
            'connection': connection.to_dict() if connection else None,
            'providers': offered_providers(),
        }

    def get(self, request):
        return Response(self._body(get_user(request)))

    def put(self, request):
        user = get_user(request)
        data = request.data
        # A missing or empty key keeps the one already saved.
        api_key = data.get('apiKey')
        if api_key is not None and not str(api_key).strip():
            api_key = None
        try:
            save_connection(user, data.get('provider'), data.get('model'), api_key, data.get('baseUrl') or '')
        except ModelConnectionError as error:
            return _refuse(error)
        return Response(self._body(user))

    def delete(self, request):
        user = get_user(request)
        ModelConnection.objects.filter(user=user).delete()
        return Response(self._body(user))


class ModelConnectionTestView(APIView):
    def post(self, request):
        user = get_user(request)
        connection = ModelConnection.objects.filter(user=user).first()
        if connection is None:
            return Response({'error': 'Connect a model first.', 'code': 'no_model'},
                            status=status.HTTP_400_BAD_REQUEST)
        try:
            reply = check_connection(connection)
        except SignalError as error:
            return _refuse(error, status.HTTP_502_BAD_GATEWAY)
        return Response({'ok': True, 'reply': reply})


def _horizon(raw):
    try:
        horizon = int(raw) if raw not in (None, '') else DEFAULT_HORIZON
    except (TypeError, ValueError):
        return None
    return horizon if horizon in HORIZONS else None


class ModelSignalView(APIView):
    def _body(self, user, signal):
        connection = ModelConnection.objects.filter(user=user).first()
        return {
            'signal': signal.to_dict() if signal else None,
            'connected': connection is not None,
            'model': connection.model if connection else None,
            'trackRecord': track_record(user),
            'horizons': [{'days': days, 'label': label} for days, label in HORIZONS.items()],
        }

    def get(self, request):
        user = get_user(request)
        symbol = str(request.query_params.get('symbol') or '').strip().upper()
        horizon = _horizon(request.query_params.get('horizon'))
        if not symbol or horizon is None:
            return Response({'error': 'symbol is required, and horizon must be 1, 5 or 20.',
                             'code': 'invalid'}, status=status.HTTP_400_BAD_REQUEST)
        signal = latest_signal(user, symbol, horizon)
        if signal is not None and signal.resolved_at is None:
            # Settle it here if its days have passed, so the worker isn't needed to see the outcome.
            if resolve_signals([signal]):
                signal.refresh_from_db()
        return Response(self._body(user, signal))

    def post(self, request):
        user = get_user(request)
        symbol = str(request.data.get('symbol') or '').strip().upper()
        horizon = _horizon(request.data.get('horizon'))
        if not symbol or len(symbol) > 20 or horizon is None:
            return Response({'error': 'symbol is required, and horizon must be 1, 5 or 20.',
                             'code': 'invalid'}, status=status.HTTP_400_BAD_REQUEST)

        counter = f'model-signal-asks:{user.pk}'
        asked = cache.get(counter, 0)
        if asked >= ASKS_PER_HOUR:
            return Response({'error': 'You have asked your model a lot in the last hour. Try again later.',
                             'code': 'too_many'}, status=status.HTTP_429_TOO_MANY_REQUESTS)
        try:
            signal = generate_signal(user, symbol, horizon, refresh=bool(request.data.get('refresh')))
        except SignalError as error:
            failed = error.code in ('model_error', 'model_unavailable', 'unreadable_answer')
            return _refuse(error, status.HTTP_502_BAD_GATEWAY if failed else status.HTTP_400_BAD_REQUEST)
        cache.set(counter, asked + 1, 3600)
        return Response(self._body(user, signal))
