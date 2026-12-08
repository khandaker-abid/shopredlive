"""Proposed platform security: TLS at Traefik, split Secrets, NetworkPolicies,
shared Redis for rate-limit / CAPTCHA / MFA state.

    python security_platform.py   ->  ../img/security-platform.png
"""

from diagrams import Cluster, Diagram, Edge
from diagrams.custom import Custom
from diagrams.k8s.compute import Cronjob
from diagrams.k8s.network import NetworkPolicy
from diagrams.k8s.podconfig import Secret
from diagrams.onprem.certificates import CertManager
from diagrams.onprem.client import User
from diagrams.onprem.database import MongoDB
from diagrams.onprem.inmemory import Redis
from diagrams.onprem.network import Traefik
from diagrams.programming.framework import NextJs
from diagrams.programming.language import NodeJS
from diagrams.saas.payment import Stripe

from _style import (AMBER, AMBER_BG, BLUE, BLUE_BG, EDGE_ATTR, GREEN, GREEN_BG,
                    GREY, NODE_ATTR, PURPLE, PURPLE_BG, RED, RED_BG, TEAL,
                    TEAL_BG, cluster, graph_attr, icon, out)

with Diagram(
    "Proposed: platform security",
    filename=out("security-platform"),
    outformat="png",
    show=False,
    direction="LR",
    graph_attr=graph_attr(nodesep="0.55", ranksep="1.0"),
    node_attr=NODE_ATTR,
    edge_attr=EDGE_ATTR,
):
    with Cluster("Internet", graph_attr=cluster(BLUE, BLUE_BG)):
        user = User("Browser\nHTTPS only")

    with Cluster("kube-system", graph_attr=cluster(TEAL, TEAL_BG)):
        traefik = Traefik("Traefik\nTLS ends here\nHSTS, :80 -> :443")
        certm = CertManager("cert-manager\nshopredlive-tls")

    with Cluster("namespace shopredlive  -  default-deny NetworkPolicy",
                 graph_attr=cluster(RED, RED_BG, style="rounded,filled,dashed", width="3")):
        netpol = NetworkPolicy("default-deny\n+ allow lists")

        with Cluster("Secrets (encrypted at rest)", graph_attr=cluster(AMBER, AMBER_BG)):
            s_pay = Secret("payments\nStripe keys")
            s_db = Secret("app-db\nMONGODB_URI\n(app user)")
            s_msg = Secret("messaging\nSignalHouse")
            s_root = Secret("mongo-root")
            s_redis = Secret("redis\nREDIS_URL")

        with Cluster("app", graph_attr=cluster(RED, "white", width="1.5")):
            fe = NextJs("frontend :3000\n/api/auth, captcha,\npayments, webhook")
            be = NodeJS("backend :8000")

        with Cluster("state", graph_attr=cluster(GREEN, GREEN_BG)):
            redis = Redis("redis :6379\nrl:*  captcha:*  mfa:*\n(no persistence)")
            mongo = MongoDB("mongo :27017")
            backup = Cronjob("mongo-backup")

    with Cluster("Egress :443 only", graph_attr=cluster(PURPLE, PURPLE_BG)):
        stripe = Stripe("Stripe")
        sh = Custom("SignalHouse", icon("signalhouse"))

    user >> Edge(label="TLS 1.2+", color=BLUE, penwidth="3") >> traefik
    certm >> Edge(label="cert", color=AMBER, style="dashed") >> traefik
    traefik >> Edge(label="HTTP :3000\n(allowed)", color=TEAL, penwidth="2") >> fe
    traefik >> Edge(label="HTTP :8000\n(allowed)", color=TEAL, penwidth="2") >> be

    fe >> Edge(label=":8000", color=RED) >> be
    fe >> Edge(label="INCR / GETDEL", color=GREEN, penwidth="2") >> redis
    be >> Edge(label="INCR", color=GREEN, penwidth="2") >> redis
    fe >> Edge(color=GREEN) >> mongo
    be >> Edge(label=":27017", color=GREEN, penwidth="2") >> mongo
    backup >> Edge(color=GREEN, style="dashed") >> mongo

    s_pay >> Edge(color=AMBER, style="dotted") >> [fe, be]
    s_db >> Edge(color=AMBER, style="dotted") >> [fe, be]
    s_msg >> Edge(color=AMBER, style="dotted") >> be
    s_root >> Edge(color=AMBER, style="dotted") >> mongo
    s_redis >> Edge(color=AMBER, style="dotted") >> redis

    netpol >> Edge(label="enforced by k3s\nnetpol controller", color=GREY, style="dotted") >> fe

    fe >> Edge(label="PaymentIntents", color=PURPLE) >> stripe
    be >> Edge(label="payout holds", color=PURPLE) >> stripe
    be >> Edge(color=PURPLE) >> sh
