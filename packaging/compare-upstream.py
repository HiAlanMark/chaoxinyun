"""Read-only three-way file inventory for upgrading a customized New API release."""
import argparse
import json
import subprocess
from pathlib import Path


def git(repo, *args):
    return subprocess.check_output(["git", "-C", str(repo), *args])


def commit(repo, ref):
    return git(repo, "rev-parse", "--verify", "--end-of-options", f"{ref}^{{commit}}").decode().strip()


def tree(repo, revision):
    entries = {}
    for line in git(repo, "ls-tree", "-r", "-z", revision).split(b"\0"):
        if line:
            meta, path = line.split(b"\t", 1)
            entries[path.decode("utf-8")] = meta
    return entries


def compare(base, target, project):
    result = {"review": [], "upstream_only": [], "already_applied": []}
    for path in sorted(base.keys() | target.keys()):
        if base.get(path) == target.get(path):
            continue
        if project.get(path) == target.get(path):
            result["already_applied"].append(path)
        elif project.get(path) == base.get(path):
            result["upstream_only"].append(path)
        else:
            result["review"].append(path)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("upstream", type=Path, help="Separate local clone of QuantumNous/new-api")
    parser.add_argument("base", help="Previous official tag or commit")
    parser.add_argument("target", help="Proposed official tag or commit")
    parser.add_argument("--project-ref", default="HEAD", help="Committed custom release to compare")
    parser.add_argument("--json", action="store_true", help="Print all paths as JSON")
    args = parser.parse_args()
    project = Path(__file__).resolve().parents[1]
    if git(project, "rev-parse", "--show-object-format") != git(args.upstream, "rev-parse", "--show-object-format"):
        parser.error("Git object formats must match")
    if args.project_ref == "HEAD" and git(project, "status", "--porcelain"):
        parser.error("Working tree is not clean. Commit your changes or pass an explicit --project-ref <commit>.")
    revisions = {
        "base": commit(args.upstream, args.base),
        "target": commit(args.upstream, args.target),
        "project": commit(project, args.project_ref),
    }
    changes = compare(
        tree(args.upstream, revisions["base"]),
        tree(args.upstream, revisions["target"]),
        tree(project, revisions["project"]),
    )
    if args.json:
        print(json.dumps({"revisions": revisions, **changes}, ensure_ascii=False, indent=2))
    else:
        print(" ".join(f"{name}={sha}" for name, sha in revisions.items()))
        print(" ".join(f"{key}={len(paths)}" for key, paths in changes.items()))
        for path in changes["review"]:
            print(path)


if __name__ == "__main__":
    main()
