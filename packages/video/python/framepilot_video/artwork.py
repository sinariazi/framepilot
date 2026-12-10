"""Source-backed architecture concept registry and verified asset staging."""
from .runtime import require, sha
from .tabler import load_pack
from .official_import import image_error
from .official_index import group_records, reference_shortlist

LABELS = {
    "generic:client": "Client",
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
