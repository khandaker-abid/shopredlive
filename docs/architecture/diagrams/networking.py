"""Network topology: local Docker Compose vs the planned single-node cluster.

    python networking.py   ->  ../img/networking.png
"""

from diagrams import Cluster, Diagram, Edge
from diagrams.k8s.compute import Pod
from diagrams.k8s.network import Ingress, Service
from diagrams.onprem.client import User
from diagrams.onprem.container import Docker
from diagrams.onprem.database import MongoDB
from diagrams.onprem.network import Internet
from diagrams.programming.framework import NextJs
from diagrams.programming.language import NodeJS

from _style import (BLUE, BLUE_BG, EDGE_ATTR, GREEN, GREY, GREY_BG, NODE_ATTR,
                    RED, RED_BG, RED_LIGHT, TEAL, TEAL_BG, cluster, graph_attr,
                    out)

with Diagram(
    "ShopRedLive - network topology",
    filename=out("networking"),
    outformat="png",
    show=False,
    direction="LR",
    graph_attr=graph_attr(nodesep="0.6", ranksep="1.1"),
    node_attr=NODE_ATTR,
    edge_attr=EDGE_ATTR,
):
    # ---------------- Docker Compose ----------------
    with Cluster("Local: docker compose up", graph_attr=cluster(BLUE, BLUE_BG)):
        dev = User("Browser\non localhost")
        with Cluster("Compose default network (Docker DNS)", graph_attr=cluster(RED, RED_BG)):
            engine = Docker("published ports\n3000 / 8000 / 27017")
            c_fe = NextJs("frontend :3000")
            c_be = NodeJS("backend :8000")
            c_db = MongoDB("mongo :27017")

    dev >> Edge(label="localhost:3000", color=BLUE, penwidth="2") >> engine
    dev >> Edge(label="localhost:8000\n(NEXT_PUBLIC_BACKEND_URL)", color=BLUE, penwidth="2") >> engine
    engine >> Edge(color=BLUE) >> c_fe
    engine >> Edge(color=BLUE) >> c_be
    c_fe >> Edge(label="http://backend:8000", color=RED) >> c_be
    c_fe >> Edge(label="mongodb://mongo:27017", color=GREEN) >> c_db
    c_be >> Edge(label="mongodb://mongo:27017", color=GREEN, penwidth="2") >> c_db

    # ---------------- Planned cluster ----------------
    with Cluster("Planned: single-node Kubernetes", graph_attr=cluster(GREY, GREY_BG)):
        net = Internet("Browser\n(campus / internet)")
        with Cluster("node :80 / :443", graph_attr=cluster(TEAL, TEAL_BG)):
            ing = Ingress("Ingress\nshopredlive.DOMAIN\napi.shopredlive.DOMAIN")
            with Cluster("namespace shopredlive  (CoreDNS)", graph_attr=cluster(RED, RED_BG)):
                s_fe = Service("frontend\nClusterIP :3000")
                s_be = Service("backend\nClusterIP :8000")
                s_db = Service("mongo\nClusterIP :27017")
                p_fe = Pod("Next.js")
                p_be = Pod("Express")
                p_db = Pod("mongo")

    net >> Edge(label="site host", color=TEAL, penwidth="2") >> ing
    net >> Edge(label="api host\n(NEXT_PUBLIC_BACKEND_URL)", color=TEAL, penwidth="2") >> ing
    ing >> Edge(color=TEAL) >> s_fe >> Edge(color=RED_LIGHT) >> p_fe
    ing >> Edge(color=TEAL) >> s_be >> Edge(color=RED_LIGHT) >> p_be
    p_fe >> Edge(label="BACKEND_URL", color=RED, style="dashed") >> s_be
    p_fe >> Edge(label="MONGODB_URI", color=GREEN, style="dashed") >> s_db
    p_be >> Edge(label="MONGODB_URI", color=GREEN, style="dashed") >> s_db
    s_db >> Edge(color=GREEN) >> p_db
