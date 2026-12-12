"""Source-backed architecture concept registry and verified asset staging."""
from .runtime import require, sha
from .tabler import load_pack
from .official_import import image_error
from .official_index import group_records, reference_shortlist

LABELS = {
    "generic:client": "Client",
    "generic:application": "Generic application",
    "generic:server": "Server",
    "generic:desktop": "Desktop client",
    "generic:database": "Database",
    "aws:api-gateway": "Amazon API Gateway",
    "aws:lambda": "AWS Lambda",
    "aws:dynamodb": "Amazon DynamoDB",
    "aws:s3": "Amazon S3",
    "aws:ec2": "Amazon EC2",
    "aws:cloudwatch": "Amazon CloudWatch",
    "aws:sqs": "Amazon SQS",
    "aws:sns": "Amazon SNS",
    "aws:eks": "Amazon EKS",
    "aws:ecs": "Amazon ECS",
    "kubernetes:service": "Kubernetes Service",
    "kubernetes:pod": "Backend Pod",
}


# The AWS general resource collection is separate from product symbols.
# White (Dark) variants are used against a dark neutral artwork surface.
# No named AWS service is used to represent a vendor-neutral application.
GENERAL_RESOURCE_MEMBERS = {
    "generic:application": "Res_Generic-Application_48_Dark.svg",
    "generic:server": "Res_Server_48_Dark.svg",
    "generic:desktop": "Res_Client_48_Dark.svg",
    "generic:database": "Res_Database_48_Dark.svg",
}


def stage_assets(plan, directory, source, manifest):
    concepts = {node["concept"] for node in plan["nodes"]}
    require(concepts and concepts <= set(LABELS), "Unknown source artwork concept")
    pack, generic = load_pack()
    shortlist = reference_shortlist(group_records(manifest["assets"]), manifest["assets"])
    by_id = {record["id"]: record for record in manifest["assets"]}
    icons = directory / "icons"
    icons.mkdir(mode=0o700)
    receipts = []
    for concept in sorted(concepts):
        name = concept.replace(":", "-") + ".svg"
        destination = icons / name
        if concept == "generic:client":
            asset = generic["device-desktop"]
            destination.write_bytes(asset["svg"].encode("utf-8"))
            (directory / "TABLER-LICENSE.txt").write_text(pack["licenseText"], encoding="utf-8")
            receipt = {"concept": concept, "id": asset["id"], "source": pack["upstream"],
                       "sourceMember": asset["sourcePath"], "revision": pack["ref"]}
        else:
            if concept in GENERAL_RESOURCE_MEMBERS:
                member = "Resource-Icons_07312026/Res_General-Icons/Res_48_Dark/" + GENERAL_RESOURCE_MEMBERS[concept]
                matches = [item for item in manifest["assets"]
                           if item["providerPack"] == "aws" and item["sourceMember"] == member
                           and item["mediaType"] == "image/svg+xml"]
                require(len(matches) == 1, "Missing or ambiguous general resource artwork: " + concept)
                record = matches[0]
                candidate = {"sha256": record["sha256"]}
            else:
                entry = shortlist[concept]
                require(entry["matchStatus"] == "exact-name-candidate" and len(entry["candidates"]) == 1, "Missing or ambiguous official icon: " + concept)
                candidate = entry["candidates"][0]
                record = by_id[candidate["assetId"]]
                require(record["providerPack"] == concept.split(":", 1)[0] and record["mediaType"] == "image/svg+xml", "Unexpected icon provider")
            original = source / record["file"]
            data = original.read_bytes()
            require(image_error(data, ".svg") is None, "Official icon no longer passes validation")
            destination.write_bytes(data)
            require(sha(destination) == candidate["sha256"] == record["sha256"], "Icon bytes changed")
            receipt = {"concept": concept, "id": record["id"], "source": record["sourcePage"],
                       "sourceMember": record["sourceMember"], "sourceFileSha256": record["sourceFileSha256"],
                       "termsPage": record["termsPage"]}
        receipts.append({**receipt, "sha256": sha(destination), "selectionStatus": "HOLD",
                         "editorialApproval": False, "rightsApproval": False})
    return receipts
