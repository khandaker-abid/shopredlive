"""Volume layout for MongoDB data and uploads, plus the backup/restore path.

    python storage.py   ->  ../img/storage.png
"""

from diagrams import Cluster, Diagram, Edge
from diagrams.generic.storage import Storage
from diagrams.k8s.compute import Cronjob, Deployment
from diagrams.k8s.storage import PV, PVC, StorageClass
from diagrams.onprem.client import User
from diagrams.onprem.database import MongoDB
from diagrams.programming.language import NodeJS

from _style import (AMBER, BLUE, BLUE_BG, EDGE_ATTR, GREEN, GREEN_BG, GREY,
                    GREY_BG, NODE_ATTR, RED, RED_BG, TEAL, TEAL_BG, cluster,
                    graph_attr, out)

with Diagram(
    "ShopRedLive - storage, backup and restore",
    filename=out("storage"),
    outformat="png",
    show=False,
    direction="LR",
    graph_attr=graph_attr(nodesep="0.6", ranksep="1.0"),
    node_attr=NODE_ATTR,
    edge_attr=EDGE_ATTR,
):
    with Cluster("namespace shopredlive", graph_attr=cluster(RED, RED_BG, width="2.5")):
        with Cluster("Deployment mongo  (1 replica, Recreate)", graph_attr=cluster(GREEN, "white", width="1.5")):
            mongo = MongoDB("mongo:7\n/data/db")
        with Cluster("Deployment backend  (1 replica, Recreate)", graph_attr=cluster(RED, "white", width="1.5")):
            be = NodeJS("Express\n/app/uploads\nfsGroup 1000")
        with Cluster("Proposed", graph_attr=cluster(AMBER, "white", style="rounded,dashed", width="1.5")):
            cron = Cronjob("mongo-backup\nnightly")
            pvc_bk = PVC("backups\n10Gi")

        with Cluster("claims", graph_attr=cluster(GREEN, GREEN_BG)):
            pvc_db = PVC("mongo-data\n5Gi RWO")
            pvc_up = PVC("uploads\n2Gi RWO")

    with Cluster("node", graph_attr=cluster(TEAL, TEAL_BG)):
        sc = StorageClass("default class\nstandard / local-path")
        pv_db = PV("dynamic PV")
        pv_up = PV("dynamic PV")
        disk = Storage("node disk\n/var/lib/rancher/k3s/storage")

    with Cluster("Off-VM (proposed)", graph_attr=cluster(GREY, GREY_BG, style="rounded,filled,dashed")):
        off = Storage("archives\n7 daily")

    with Cluster("Restore", graph_attr=cluster(BLUE, BLUE_BG)):
        admin = User("admin, kubectl exec\n(archive pulled\nfrom off-VM copy)")

    mongo >> Edge(label="volumeMount", color=GREEN, penwidth="2.5") >> pvc_db
    be >> Edge(label="volumeMount", color=GREEN, penwidth="2.5") >> pvc_up
    pvc_db >> Edge(label="bound", color=TEAL) >> pv_db
    pvc_up >> Edge(label="bound", color=TEAL) >> pv_up
    sc >> Edge(label="provisions", color=TEAL, style="dashed") >> [pv_db, pv_up]
    [pv_db, pv_up] >> Edge(color=GREY) >> disk

    cron >> Edge(label="mongodump", color=AMBER) >> mongo
    cron >> Edge(label="tar (read-only)", color=AMBER, style="dashed") >> pvc_up
    cron >> Edge(label="write", color=AMBER, penwidth="2") >> pvc_bk
    pvc_bk >> Edge(label="rsync / rclone", color=GREY, style="dashed", penwidth="2") >> off

    admin >> Edge(label="mongorestore --drop", color=BLUE, penwidth="2") >> mongo
    admin >> Edge(label="tar xzf", color=BLUE) >> be
