"""Trust boundaries and where each security check runs.

    python security_architecture.py   ->  ../img/security-architecture.png
"""

from diagrams import Cluster, Diagram, Edge
from diagrams.custom import Custom
from diagrams.onprem.client import User
from diagrams.onprem.database import MongoDB
from diagrams.programming.framework import NextJs
from diagrams.programming.language import NodeJS
from diagrams.saas.payment import Stripe

from _style import (AMBER, AMBER_BG, BLUE, BLUE_BG, EDGE_ATTR, GREEN, GREEN_BG,
                    GREY, NODE_ATTR, PURPLE, PURPLE_BG, RED, RED_BG, cluster,
                    graph_attr, icon, out)


def boundary(color, bg):
    return cluster(color, bg, style="rounded,filled,dashed", width="2.5")


with Diagram(
    "ShopRedLive - trust boundaries and security layers",
    filename=out("security-architecture"),
    outformat="png",
    show=False,
    direction="LR",
    graph_attr=graph_attr(ranksep="0.8", nodesep="0.5"),
    node_attr=NODE_ATTR,
    edge_attr=EDGE_ATTR,
):
    with Cluster("Boundary 0: untrusted client", graph_attr=boundary(BLUE, BLUE_BG)):
        browser = User("Browser\nsolves PoW\n(ProofOfWorkCaptcha.js)")

    with Cluster("Boundary 1: our servers", graph_attr=boundary(RED, RED_BG)):
        with Cluster("Next.js :3000  /api/auth/*  (login, register, reset)",
                     graph_attr=cluster(AMBER, "white", width="1.5")):
            rl = Custom("rate limit\n(in-memory Map)", icon("ratelimit"))
            pow_ = Custom("PoW CAPTCHA\nsingle use, 10 min", icon("captcha"))
            lock = Custom("lockout\n5 fails -> 30 min", icon("lockout"))
            mod = Custom("banned /\nsuspended", icon("moderation"))
            mfa = Custom("device fingerprint\n+ MFA code", icon("mfa"))
            rl >> Edge(color=AMBER, penwidth="2") >> pow_ >> Edge(color=AMBER, penwidth="2") >> lock \
                >> Edge(color=AMBER, penwidth="2") >> mod >> Edge(color=AMBER, penwidth="2") >> mfa

        with Cluster("Next.js :3000  /api/payments/create-intent",
                     graph_attr=cluster(AMBER, "white", width="1.5")):
            vel = Custom("velocity\n30 min window", icon("velocity"))
            tri = Custom("triangulation\nship addr vs IP geo", icon("triangulation"))
            vel >> Edge(color=AMBER, penwidth="2") >> tri

        with Cluster("Next.js :3000  /api/stripe/webhook", graph_attr=cluster(PURPLE, "white", width="1.5")):
            sig = Custom("signature check\n(webhook secret)", icon("signature"))
            hold = Custom("payout hold\n14 days", icon("payouthold"))
            sig >> Edge(label="dispute", color=RED) >> hold

        with Cluster("Express :8000", graph_attr=cluster(RED, "white", width="1.5")):
            express = NodeJS("server.js\n/users/verify-login\nPATCH /orders/:id")

    with Cluster("Boundary 2: data", graph_attr=boundary(GREEN, GREEN_BG)):
        mongo = MongoDB("users: lockUntil,\nknownDevices, mfa hash\norders: fraudFlags\n(shared with Express)")

    with Cluster("Boundary 3: third parties", graph_attr=boundary(PURPLE, PURPLE_BG)):
        stripe = Stripe("Stripe")

    browser >> Edge(label="credentials + PoW", color=BLUE, penwidth="2") >> rl
    browser >> Edge(label="checkout", color=BLUE, penwidth="2") >> vel
    browser >> Edge(label="REST", color=BLUE, style="dashed") >> express
    mfa >> Edge(label="reads/writes", color=GREEN, penwidth="2") >> mongo
    tri >> Edge(label="PaymentIntent", color=PURPLE) >> stripe
    stripe >> Edge(label="signed event", color=PURPLE, style="dashed") >> sig
    hold >> Edge(label="manual payouts", color=PURPLE, style="dotted") >> stripe
    express >> Edge(label="disputed/refunded\n-> payout hold", color=GREY, style="dotted") >> stripe
