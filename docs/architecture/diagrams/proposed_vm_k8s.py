"""Proposed production layout: one VM running k3s, Traefik + cert-manager TLS,
MongoDB and uploads on PVCs, nightly backups.

    python proposed_vm_k8s.py   ->  ../img/proposed-vm-k8s.png
"""

from diagrams import Cluster, Diagram, Edge
from diagrams.custom import Custom
from diagrams.generic.network import Firewall
from diagrams.generic.os import Ubuntu
from diagrams.generic.storage import Storage
from diagrams.k8s.compute import Cronjob, Deployment
from diagrams.k8s.network import Ingress, Service
from diagrams.k8s.podconfig import Secret
from diagrams.k8s.storage import PVC, StorageClass
from diagrams.onprem.certificates import CertManager, LetsEncrypt
from diagrams.onprem.container import K3S
from diagrams.onprem.database import MongoDB
from diagrams.onprem.network import Internet, Traefik
from diagrams.programming.framework import NextJs
from diagrams.programming.language import NodeJS
from diagrams.saas.payment import Stripe

from _style import (AMBER, AMBER_BG, BLUE, BLUE_BG, EDGE_ATTR, GREEN, GREEN_BG,
                    GREY, GREY_BG, NODE_ATTR, PURPLE, PURPLE_BG, RED, RED_BG,
                    RED_LIGHT, TEAL, TEAL_BG, cluster, graph_attr, icon, out)

with Diagram(
    "Proposed: ShopRedLive on a VM with k3s",
    filename=out("proposed-vm-k8s"),
    outformat="png",
    show=False,
    direction="LR",
    graph_attr=graph_attr(nodesep="0.55", ranksep="0.9", fontsize="26"),
    node_attr=NODE_ATTR,
    edge_attr=EDGE_ATTR,
):
    with Cluster("Internet", graph_attr=cluster(BLUE, BLUE_BG)):
        users = Internet("Students\nshopredlive.DOMAIN\napi.shopredlive.DOMAIN")
        le = LetsEncrypt("Let's Encrypt")

    with Cluster("Department VM  (Ubuntu LTS)", graph_attr=cluster(GREY, GREY_BG, width="2.5")):
        os_ = Ubuntu("unattended\nupgrades")
        fw = Firewall("ufw\n22 campus-only\n80 / 443 open")

        with Cluster("k3s single node", graph_attr=cluster(TEAL, TEAL_BG, width="2.5")):
            k3s = K3S("k3s\ncontainerd + CoreDNS")
            traefik = Traefik("Traefik\n:80 -> :443")

            with Cluster("ns cert-manager", graph_attr=cluster(AMBER, AMBER_BG)):
                certm = CertManager("ClusterIssuer\nletsencrypt")

            with Cluster("namespace shopredlive", graph_attr=cluster(RED, RED_BG, width="2.5")):
                ing = Ingress("Ingress\nTLS shopredlive-tls")
                secret = Secret("Secret\nMongo, Stripe,\nSignalHouse")

                with Cluster("frontend", graph_attr=cluster(RED, "white", width="1.2")):
                    fe_svc = Service("svc :3000")
                    fe = NextJs("Next.js")

                with Cluster("backend", graph_attr=cluster(RED, "white", width="1.2")):
                    be_svc = Service("svc :8000")
                    be = NodeJS("Express")

                with Cluster("mongo", graph_attr=cluster(GREEN, "white", width="1.2")):
                    db_svc = Service("svc :27017\nClusterIP only")
                    db = MongoDB("mongo:7\nauth on")

                with Cluster("storage (local-path)", graph_attr=cluster(GREEN, GREEN_BG)):
                    pvc_db = PVC("mongo-data\n5Gi")
                    pvc_up = PVC("uploads\n2Gi")
                    pvc_bk = PVC("backups\n10Gi")
                    sc = StorageClass("local-path")

                backup = Cronjob("mongo-backup\nnightly mongodump")

    with Cluster("Off-VM", graph_attr=cluster(GREEN, GREEN_BG)):
        offsite = Storage("backup copy\n(7 daily)")

    with Cluster("Third-party APIs", graph_attr=cluster(PURPLE, PURPLE_BG)):
        stripe = Stripe("Stripe")
        sh = Custom("SignalHouse", icon("signalhouse"))

    # traffic in
    users >> Edge(label="HTTPS 443", color=BLUE, penwidth="3") >> fw
    fw >> Edge(color=BLUE, penwidth="3") >> traefik
    traefik >> Edge(label="Host routing", color=TEAL, penwidth="2.5") >> ing
    ing >> Edge(label="site", color=TEAL, penwidth="2") >> fe_svc >> Edge(color=RED_LIGHT) >> fe
    ing >> Edge(label="api", color=TEAL, penwidth="2") >> be_svc >> Edge(color=RED_LIGHT) >> be

    # TLS
    le >> Edge(label="HTTP-01", color=AMBER, style="dashed") >> certm
    certm >> Edge(label="cert", color=AMBER, style="dashed") >> ing

    # in-cluster
    fe >> Edge(label="BACKEND_URL", color=RED, style="dashed") >> be_svc
    fe >> Edge(color=GREEN, style="dashed") >> db_svc
    be >> Edge(label="MONGODB_URI", color=GREEN, penwidth="2") >> db_svc >> Edge(color=GREEN) >> db
    secret >> Edge(label="env", color=AMBER, style="dotted") >> [fe, be, db]

    # storage + backups
    db >> Edge(label="/data/db", color=GREEN, penwidth="2") >> pvc_db
    be >> Edge(label="/app/uploads", color=GREEN, penwidth="2") >> pvc_up
    backup >> Edge(label="dump", color=GREEN) >> db_svc
    backup >> Edge(color=GREEN) >> pvc_bk
    [pvc_db, pvc_up, pvc_bk] >> Edge(color=GREY, style="dotted") >> sc
    pvc_bk >> Edge(label="rsync / rclone", color=GREEN, style="dashed") >> offsite

    # outbound
    be >> Edge(color=PURPLE) >> sh
    be >> Edge(label="payout holds", color=PURPLE) >> stripe
    fe >> Edge(label="PaymentIntents", color=PURPLE) >> stripe
