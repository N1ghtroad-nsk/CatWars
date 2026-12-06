#!/usr/bin/env python3
"""Static file server.

Same as `python -m http.server`, but also understands absolute-form request
lines ("GET http://host:port/path HTTP/1.1"), which proxies send when they
forward requests. Plain http.server returns 404 for those.
"""
import os
import sys
import urllib.parse
import http.server


class Handler(http.server.SimpleHTTPRequestHandler):
    def translate_path(self, path):
        # Requests via a proxy arrive as "http://host:port/path" --
        # keep only the path part.
        if "://" in path:
            path = urllib.parse.urlsplit(path).path or "/"
        return super().translate_path(path)


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    os.chdir(os.path.dirname(os.path.abspath(__file__)))
    with http.server.ThreadingHTTPServer(("0.0.0.0", port), Handler) as httpd:
        print(f"Serving {os.getcwd()}")
        print(f"  http://localhost:{port}/")
        print("Ctrl+C to stop")
        httpd.serve_forever()
