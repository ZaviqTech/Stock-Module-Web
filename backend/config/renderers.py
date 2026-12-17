from rest_framework.renderers import JSONRenderer
from rest_framework.status import is_success

class CustomJSONRenderer(JSONRenderer):
    """
    A custom JSON renderer that enforces a standard response envelope:
    {
        "success": boolean,
        "message": string,
        "data": payload
    }
    """
    def render(self, data, accepted_media_type=None, renderer_context=None):
        # Allow default DRF Browsable API to render unhindered if this renderer is somehow used there (usually it isn't, but safety first).
        
        status_code = renderer_context.get('response').status_code
        success = is_success(status_code)
        
        response_data = {
            'success': success,
            'message': 'Success' if success else 'Error',
            'data': None
        }
        
        if data is not None:
            # If the response is already in the standardized format, bypass wrapping
            if isinstance(data, dict) and 'success' in data and 'data' in data:
                return super().render(data, accepted_media_type, renderer_context)
                
            # If it's a dict containing an 'error' or 'message' key, extract them to the root
            if isinstance(data, dict):
                if 'error' in data:
                    response_data['message'] = data.pop('error')
                    response_data['data'] = data if data else None
                elif 'message' in data:
                    response_data['message'] = data.pop('message')
                    response_data['data'] = data if data else None
                else:
                    response_data['data'] = data

                # Preserve 'exists' flag at top-level if present in data dict so direct checks work
                if isinstance(response_data['data'], dict) and 'exists' in response_data['data']:
                    response_data['exists'] = response_data['data']['exists']
            else:
                # Lists, strings, etc.
                response_data['data'] = data
                
        # Use super().render to handle the final serialization
        return super().render(response_data, accepted_media_type, renderer_context)
