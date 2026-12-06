"""Open Papertrade MCP server.

Public API:
    from papertrade_mcp import build_server
    build_server()   # returns a FastMCP instance ready to serve
"""
from ._version import __version__
from .server import build_server

__all__ = ['build_server', '__version__']
