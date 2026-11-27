"""Try to reach each address given, from wherever this runs, and say what happened.

Used to test the walls around the public demo, from inside its Docker networks: a
throwaway container joins the network and runs this script, read from standard input
(the image needs nothing but Python):

    sudo docker run --rm -i --network redhour-demo-net python:3.14-slim \\
        python3 - redhour-demo:8765 gateway:22 192.168.1.1:80 1.1.1.1:443 < tools/check_walls.py

Each argument is host:port. "gateway" means the host itself, at its address on this
network. For each one it prints:
    OPEN      connected: nothing stopped it
    REFUSED   reached the machine, but nothing listens on that port: no wall in the way
    BLOCKED   no answer within 3 seconds, or no route there: something stopped it
    NO NAME   the name couldn't be looked up
"""
import socket
import sys


def own_address():
    return socket.gethostbyname(socket.gethostname())


def gateway():
    # Docker gives the host the first address of each network: x.y.z.1
    return own_address().rsplit(".", 1)[0] + ".1"


def attempt(host, port):
    try:
        with socket.create_connection((host, port), timeout=3):
            return "OPEN"
    except ConnectionRefusedError:
        return "REFUSED"
    except socket.gaierror:
        return "NO NAME"
    except OSError:          # timed out, or no route
        return "BLOCKED"


def main(targets):
    print(f"From {own_address()} (the host here is {gateway()}):")
    for target in targets:
        host, port = target.rsplit(":", 1)
        address = gateway() if host == "gateway" else host
        print(f"  {attempt(address, int(port)):8}  {target}")


if __name__ == "__main__":
    main(sys.argv[1:])
