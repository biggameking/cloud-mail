"""Prevent Python socket egress in the local-only Blender runtime.

This is an additional Python boundary, not an OS sandbox or a claim that
arbitrary native code is safe. Paid and online generation are outside this leaf.
"""

import sys


LOOPBACK = ("127.0.0.1", "::1", "localhost")


def local_socket_only(event, arguments):
    if event == "socket.getaddrinfo":
        host = arguments[0]
        if host not in LOOPBACK:
            raise PermissionError("local-runtime-network-boundary")
    elif event in ("socket.connect", "socket.bind"):
        address = arguments[1]
        if not isinstance(address, tuple) or address[0] not in LOOPBACK:
            raise PermissionError("local-runtime-network-boundary")


def install():
    sys.addaudithook(local_socket_only)
