"""Context/container view of ShopRedLive as it runs today (local dev).

    python current_system.py   ->  ../img/current-system.png
"""

from diagrams import Cluster, Diagram, Edge
from diagrams.custom import Custom
from diagrams.generic.storage import Storage
from diagrams.onprem.client import User
from diagrams.onprem.database import MongoDB
from diagrams.programming.framework import NextJs
from diagrams.programming.language import NodeJS
from diagrams.saas.payment import Stripe

from _style import (BLUE, BLUE_BG, EDGE_ATTR, GREEN, GREEN_BG, GREY, NODE_ATTR,
                    PURPLE, PURPLE_BG, RED, RED_BG, RED_LIGHT, cluster,
                    graph_attr, icon, out)

with Diagram(
    "ShopRedLive - current system (end of Spring 2026)",
    filename=out("current-system"),
    outformat="png",
    show=False,
    direction="TB",
    graph_attr=graph_attr(),
    node_attr=NODE_ATTR,
    edge_attr=EDGE_ATTR,
):
    with Cluster("Student", graph_attr=cluster(BLUE, BLUE_BG)):
        browser = User("Browser\nReact UI + AuthContext\n(localStorage)")

    with Cluster("Developer laptop  (npm run dev:all)", graph_attr=cluster(RED, RED_BG)):
        with Cluster("Next.js 16  :3000  (src/)", graph_attr=cluster(RED, "white", width="1.5")):
            nextjs = NextJs("App Router pages\n+ /api routes")

        with Cluster("Express 5  :8000  (server/)", graph_attr=cluster(RED, "white", width="1.5")):
            express = NodeJS("server.js\n~40 routes\nsecurity / stripe /\nsignalhouse services")
            uploads = Storage("uploads/\n(multer diskStorage)")

        with Cluster("Data", graph_attr=cluster(GREEN, GREEN_BG)):
            mongo = MongoDB("mongod\n127.0.0.1:27017\ndb: shopredlive")

    with Cluster("Third-party APIs", graph_attr=cluster(PURPLE, PURPLE_BG)):
        stripe = Stripe("Stripe\npayments + payouts")
        signalhouse = Custom("SignalHouse\nmessaging", icon("signalhouse"))

    browser >> Edge(label="pages, /api/auth/*,\n/api/payments/*", color=BLUE, penwidth="2") >> nextjs
    browser >> Edge(label="REST via NEXT_PUBLIC_BACKEND_URL\n+ GET /uploads/*", color=RED, penwidth="2") >> express
    nextjs >> Edge(label="BACKEND_URL\n(/api/products proxy)", color=RED_LIGHT, style="dashed") >> express
    nextjs >> Edge(label="Mongoose\n(MONGODB_URI)", color=GREEN) >> mongo
    express >> Edge(label="Mongoose", color=GREEN, penwidth="2") >> mongo
    express >> Edge(color=GREY) >> uploads
    nextjs >> Edge(label="PaymentIntents", color=PURPLE) >> stripe
    stripe >> Edge(label="webhook\n/api/stripe/webhook", color=PURPLE, style="dashed") >> nextjs
    express >> Edge(label="pause payouts", color=PURPLE, style="dotted") >> stripe
    express >> Edge(label="channels + messages", color=PURPLE) >> signalhouse
