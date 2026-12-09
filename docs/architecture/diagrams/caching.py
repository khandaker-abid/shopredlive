"""Current caching layers plus the proposed Redis cache.

    python caching.py   ->  ../img/caching.png
"""

from diagrams import Cluster, Diagram, Edge
from diagrams.generic.storage import Storage
from diagrams.k8s.compute import Cronjob
from diagrams.onprem.client import Client
from diagrams.onprem.database import MongoDB
from diagrams.onprem.inmemory import Redis
from diagrams.programming.framework import NextJs, React
from diagrams.programming.language import NodeJS

from _style import (AMBER, AMBER_BG, BLUE, BLUE_BG, EDGE_ATTR, GREEN, GREEN_BG,
                    GREY, NODE_ATTR, RED, RED_BG, cluster, graph_attr, out)

with Diagram(
    "ShopRedLive - caching layers (current + proposed Redis)",
    filename=out("caching"),
    outformat="png",
    show=False,
    direction="LR",
    graph_attr=graph_attr(nodesep="0.6", ranksep="1.2"),
    node_attr=NODE_ATTR,
    edge_attr=EDGE_ATTR,
):
    with Cluster("Browser (current)", graph_attr=cluster(BLUE, BLUE_BG)):
        ui = React("components")
        apijs = Client("api.js Map\n60 s TTL, per tab")
        ls = Storage("localStorage\nuser, recentlyViewed,\nwishlist")
        httpc = Storage("HTTP cache\n/_next/static\n/uploads (ETag)")

    with Cluster("Servers", graph_attr=cluster(RED, RED_BG)):
        nxt = NextJs("Next.js\nroute handlers\n(dynamic, uncached)")
        exp = NodeJS("Express\nJSON + weak ETag\n/uploads static")

    with Cluster("Proposed", graph_attr=cluster(AMBER, AMBER_BG, style="rounded,filled,dashed", width="2.5")):
        redis = Redis("redis :6379\nsess:*   rl:*\nproducts:feed:*\nproduct:*\ncategories")
        job = Cronjob("expireListings\nevery minute")

    with Cluster("Data", graph_attr=cluster(GREEN, GREEN_BG)):
        mongo = MongoDB("MongoDB\nsource of truth")

    ui >> Edge(label="Sidebar only", color=BLUE) >> apijs
    ui >> Edge(color=BLUE, style="dotted") >> ls
    ui >> Edge(label="most fetches\n(uncached)", color=BLUE, penwidth="2") >> exp
    apijs >> Edge(label="miss", color=BLUE, style="dashed") >> exp
    httpc >> Edge(label="revalidate", color=GREY, style="dotted") >> exp
    ui >> Edge(label="/api/auth, /api/payments", color=BLUE) >> nxt

    exp >> Edge(xlabel="cache-aside\nGET, then SET EX", color=AMBER, penwidth="2.5") >> redis
    nxt >> Edge(label="sessions, rate limits", color=AMBER, penwidth="2") >> redis
    exp >> Edge(label="on miss", color=GREEN, penwidth="2") >> mongo
    nxt >> Edge(label="auth, payments", color=GREEN) >> mongo
    job >> Edge(label="INCR feed ver", color=AMBER, style="dashed") >> redis
    job >> Edge(label="updateMany expired", color=GREEN, style="dashed") >> mongo
