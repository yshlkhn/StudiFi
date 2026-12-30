"""Entry point.  Dev: `python wsgi.py`   Production: `gunicorn wsgi:app`"""
import os

from studifi_api.app import create_app

app = create_app()

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.getenv("PORT", "5000")), debug=True)
