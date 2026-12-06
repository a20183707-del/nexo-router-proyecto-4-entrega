#!/usr/bin/env python3
"""Assemble this repository's runtime on a pinned linux/amd64 base, without a daemon."""
import argparse
import gzip
import hashlib
import json
import os
import re
import shutil
import subprocess
import tarfile
import tempfile
from functools import partial
from pathlib import Path

BASE = "sha256:12f54cafa58d0e96554ae05871e29663ff7241836377dc9a7916449b8adb062c"
REGISTRY = "https://mirror.gcr.io/v2/library/node/"
# Stop on a changed recipe: this assembles a known final stage, it is not a Dockerfile parser.
DOCKERFILE = "1e7cb3c269a654d4793dbe546961402361feda691c5abcf19c2962cbbcf9b5e7"
HARDENED_DOCKERFILE = "9f423ceb2ab6fb506f89fad4c45887ee4c87e5ec5af20e10fa6d6331e6d1cd05"
APK_ROOT = "https://dl-cdn.alpinelinux.org/alpine/v3.24/main/x86_64/"
APKS = {
    "libcrypto3-3.5.9-r1.apk": "042026082cc9bc7872d1baa81755c50efa70b05f03b5369fdc5f0a1303009720",
    "libssl3-3.5.9-r1.apk": "18c5778cbe52e1991303f8531970b05d4e6e036ea08349322f7422f42a689dc7",
    "zlib-1.4-r0.apk": "7b05bc778b8b25cd880835b40114182bd4d1581717504d0129c810c0a14291cb",
}
REMOVED = ["opt/yarn-v1.22.22", "usr/local/lib/node_modules", "usr/local/bin/npm",
           "usr/local/bin/npx", "usr/local/bin/yarn", "usr/local/bin/yarnpkg",
           "usr/local/bin/corepack", "var/log/apk.log"]
MEDIA = "application/vnd.oci.image."
RUNTIME = ["package.json", "dist", "server", "core"]


def sha(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()


def fetch(cache, category, digest):
    file = cache / digest.split(":")[1]
    if not file.exists():
        result = file.with_suffix(".part")
        subprocess.run(["curl", "-fsSL", "--retry", "2", "--max-time", "180", "-o", result,
                        REGISTRY + category + "/" + digest], check=True)
        if "sha256:" + sha(result) != digest:
            raise ValueError("Downloaded digest mismatch: " + digest)
        result.replace(file)
    if "sha256:" + sha(file) != digest:
        raise ValueError("Cache digest mismatch: " + digest)
    return file


def sandbox(root, arguments, bind=None):
    command = ["bwrap", "--unshare-user", "--unshare-pid", "--die-with-parent",
               "--ro-bind", root, "/", "--proc", "/proc", "--dev", "/dev", "--tmpfs", "/tmp"]
    if bind:
        command += ["--bind", bind, "/app"]
    command += ["--chdir", "/app", "--clearenv", "--setenv", "HOME", "/tmp",
                "--setenv", "PATH", "/usr/local/bin:/usr/bin:/bin", "--setenv", "NODE_ENV", "production",
                "--", *arguments]
    return subprocess.check_output(command, text=True, stderr=subprocess.STDOUT, timeout=180)


def tree_files(root, names):
    for name in sorted(names):
        entry = root / name
        yield entry
        if entry.is_dir():
            yield from sorted(entry.rglob("*"))


def make_layer(source, tar_path, root, changed, removed):
    files = {}
    with tarfile.open(tar_path, "w", format=tarfile.GNU_FORMAT) as layer:
        add_system_patch(layer, root, changed, removed)
        top = tarfile.TarInfo("app")
        top.type, top.mode = tarfile.DIRTYPE, 0o755
        layer.addfile(top)
        for file in tree_files(source, RUNTIME):
            name = file.relative_to(source).as_posix()
            item = layer.gettarinfo(file, "app/" + name)
            if not (item.isfile() or item.isdir()):
                raise ValueError("Unexpected runtime entry: " + name)
            item.uid = item.gid = 1000
            item.uname = item.gname = ""
            item.mtime = 0
            item.mode = 0o755 if item.isdir() or item.mode & 0o111 else 0o644
            if item.isfile():
                files[name] = sha(file)
                with file.open("rb") as data:
                    layer.addfile(item, data)
            else:
                layer.addfile(item)
    return files


def db_and_libraries(root):
    targets = [root / "etc/apk/world", root / "lib/apk/db/installed", root / "lib/apk/db/scripts.tar.gz",
               root / "lib/apk/db/triggers", *(root / "usr/lib").glob("libcrypto.so*"),
               *(root / "usr/lib").glob("libssl.so*"), *(root / "usr/lib").glob("libz.so*")]
    return {p.relative_to(root).as_posix(): ("link:" + os.readlink(p) if p.is_symlink() else sha(p))
            for p in targets if p.is_symlink() or p.is_file()}


def harden(root, cache, work):
    packages = work / "apks"
    packages.mkdir()
    for name, checksum in APKS.items():
        src = cache / name
        if not src.exists():
            subprocess.run(["curl", "-fsSL", "--retry", "2", "--max-time", "120",
                            "-o", src, APK_ROOT + name], check=True)
        if sha(src) != checksum:
            raise ValueError("Alpine package checksum mismatch: " + name)
        shutil.copyfile(src, packages / name)
    before = db_and_libraries(root)
    # A private user namespace maps this UID 0 to the invoking, unprivileged host account.
    # The signed local APKs are verified by apk against the pinned image's Alpine keys.
    subprocess.run(["bwrap", "--unshare-user", "--uid", "0", "--gid", "0", "--unshare-pid",
                    "--die-with-parent", "--bind", root, "/", "--proc", "/proc", "--dev", "/dev",
                    "--ro-bind", packages, "/tmp", "--clearenv", "--setenv", "PATH", "/sbin:/usr/bin:/bin",
                    "--", "/bin/sh", "-ec",
                    "apk --repositories-file /dev/null --no-network --no-cache add --upgrade /tmp/*.apk"],
                   check=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    after = db_and_libraries(root)
    for name in REMOVED:
        path = root / name
        if path.is_symlink() or path.is_file():
            path.unlink()
        elif path.is_dir():
            shutil.rmtree(path)
        else:
            raise ValueError("Unexpected base layout: " + name)
    changed = sorted(name for name, digest in after.items() if before.get(name) != digest)
    removed = sorted(set(before) - set(after) | set(REMOVED))
    return changed, removed


def add_system_patch(layer, root, changed, removed):
    for name in removed:
        old = Path(name)
        marker = tarfile.TarInfo((old.parent / (".wh." + old.name)).as_posix())
        marker.type, marker.mode = tarfile.REGTYPE, 0o000
        layer.addfile(marker)
    for name in changed:
        file = root / name
        item = layer.gettarinfo(file, name)
        item.uid = item.gid = item.mtime = 0
        item.uname = item.gname = ""
        if item.isfile():
            with file.open("rb") as data:
                layer.addfile(item, data)
        else:
            layer.addfile(item)


def apply_layer(file, root):
    # Outer base uses absolute symlinks for system tools. Known patch paths are ordinary directories.
    with tarfile.open(file, "r:gz") as archive:
        members = archive.getmembers()
        for item in members:
            path = Path(item.name)
            if path.is_absolute() or ".." in path.parts:
                raise ValueError("Unexpected layer path")
            if path.name.startswith(".wh."):
                target = root / path.parent / path.name[4:]
                if target.is_dir() and not target.is_symlink():
                    shutil.rmtree(target)
                elif target.exists() or target.is_symlink():
                    target.unlink()
        for item in members:
            if Path(item.name).name.startswith(".wh."):
                continue
            destination = root / item.name
            if destination.is_symlink():
                destination.unlink()
            if item.isdir():
                destination.mkdir(parents=True, exist_ok=True)
            elif item.issym():
                destination.symlink_to(item.linkname)
            elif item.isfile():
                destination.parent.mkdir(parents=True, exist_ok=True)
                with archive.extractfile(item) as source, destination.open("wb") as target:
                    shutil.copyfileobj(source, target)
                destination.chmod(item.mode)
            else:
                raise ValueError("Unsupported generated layer entry")


SMOKE = """
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {once} from 'node:events';
const probe = createServer().listen(0, '127.0.0.1'); await once(probe,'listening');
const port=probe.address().port; await new Promise(resolve=>probe.close(resolve));
const child=spawn('docker-entrypoint.sh',['node','server/node.mjs','--host','127.0.0.1'],{env:{...process.env,PORT:String(port)},stdio:['ignore','pipe','pipe']});
try {
 await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error('Exited before ready')})]);
 const url='http://127.0.0.1:'+port;
 const home=await fetch(url+'/');
 const status=await fetch(url+'/api/status');
 const route=await fetch(url+'/api/route',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({mode:'demo',prompt:'¿Qué es DNS?'})});
 const s=await status.json(),r=await route.json();
 if(!home.ok||!(await home.text()).includes('Nexo')||!status.ok||s.liveAvailable||!route.ok||r.mode!=='demo') throw Error('Smoke failed');
 console.log(JSON.stringify({uid:process.getuid(),node:process.version,home:home.status,status:status.status,route:route.status,mode:r.mode,tier:r.tier,liveAvailable:s.liveAvailable}));
} finally {child.kill(); if(child.exitCode===null && child.signalCode===null) await once(child,'exit');}
"""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", type=Path, default=Path(__file__).resolve().parents[1])
    inputs = parser.add_mutually_exclusive_group()
    inputs.add_argument("--revision", help="Git commit containing the input files; default HEAD")
    inputs.add_argument("--source-tree", type=Path, help="Clean project tree from an unpacked ZIP, without .git or dist")
    parser.add_argument("--cache", type=Path, required=True, help="Verified download cache")
    parser.add_argument("--output", type=Path, required=True, help="New directory outside the checkout")
    args = parser.parse_args()
    repo, cache, out = (p.resolve() for p in (args.repo, args.cache, args.output))
    if out.is_relative_to(repo) or cache.is_relative_to(repo):
        raise ValueError("Choose cache and output directories outside the checkout")
    out.mkdir(parents=True, exist_ok=False)
    cache.mkdir(parents=True, exist_ok=True)
    fetch_base = partial(fetch, cache)
    revision = args.revision or "HEAD"
    commit = None if args.source_tree else subprocess.check_output(["git", "-C", repo, "rev-parse", "--verify",
                                      "--end-of-options", revision + "^{commit}"], text=True).strip()
    base_manifest = json.loads(fetch_base("manifests", BASE).read_bytes())
    config = json.loads(fetch_base("blobs", base_manifest["config"]["digest"]).read_bytes())
    if (config["os"], config["architecture"]) != ("linux", "amd64"):
        raise ValueError("Unexpected platform")
    layout = out / "layout"
    blobs = layout / "blobs/sha256"
    blobs.mkdir(parents=True)

    def store(file, media, digest=None):
        digest = digest or "sha256:" + sha(file)
        target = blobs / digest.split(":")[1]
        shutil.copyfile(file, target)
        return {"mediaType": media, "digest": digest, "size": target.stat().st_size}

    with tempfile.TemporaryDirectory(dir=out) as temp:
        work = Path(temp)
        root, source = work / "rootfs", work / "src"
        root.mkdir()
        source.mkdir()
        archive = work / "context.tar"
        if args.source_tree:
            tree = args.source_tree.resolve()
            if (tree / ".git").exists() or (tree / "dist").exists() or out.is_relative_to(tree) or cache.is_relative_to(tree):
                raise ValueError("Choose a clean, extracted source tree and keep output/cache separate")
            if any(part.name.startswith(".env") or part.name.startswith("gha-creds-") for part in tree.rglob("*")):
                raise ValueError("Use only the distributed clean project archive")
            if any(item.is_symlink() for item in tree.rglob("*")):
                raise ValueError("Unexpected symlink in source tree")
            shutil.copytree(tree, source, dirs_exist_ok=True)
        else:
            subprocess.run(["git", "-C", repo, "archive", "-o", archive, commit], check=True)
            subprocess.run(["tar", "xf", archive, "-C", source], check=True)
        recipe = sha(source / "Dockerfile")
        if recipe not in (DOCKERFILE, HARDENED_DOCKERFILE):
            raise ValueError("Dockerfile changed. Reconcile the final stage before assembling an OCI.")
        context_files = {p.relative_to(source).as_posix(): sha(p) for p in sorted(source.rglob("*")) if p.is_file()}
        for layer in base_manifest["layers"]:
            file = fetch_base("blobs", layer["digest"])
            with tarfile.open(file) as tar:
                if any(Path(name).name.startswith(".wh.") for name in tar.getnames()):
                    raise ValueError("This pinned-base extractor does not support whiteouts")
            subprocess.run(["tar", "xzf", file, "--no-same-owner", "--no-overwrite-dir", "-C", root], check=True)
            store(file, layer["mediaType"], layer["digest"])
        (root / "app").mkdir(exist_ok=True)
        build_log = sandbox(root, ["/bin/sh", "-ec", "node scripts/build.mjs && node --test tests/*.test.mjs"], source)
        (out / "tests.tap").write_text(build_log)
        stats = {key: int(value) for key, value in re.findall(r"^# (tests|pass|fail|skipped) (\d+)$", build_log, re.M)}
        if stats.get("fail") != 0 or not stats.get("pass"):
            raise ValueError("Tests did not complete")
        application = work / "application.tar"
        if recipe == HARDENED_DOCKERFILE:
            patch_root = work / "patch-root"
            shutil.copytree(root, patch_root, symlinks=True)
            changed, removed = harden(patch_root, cache, work)
        else:
            patch_root, changed, removed = root, [], []
        runtime_files = make_layer(source, application, patch_root, changed, removed)
        compressed = work / "application.tgz"
        with application.open("rb") as src, compressed.open("wb") as dst:
            with gzip.GzipFile(filename="", mode="wb", fileobj=dst, mtime=0, compresslevel=9) as zipped:
                shutil.copyfileobj(src, zipped)
        app_layer = store(compressed, MEDIA + "layer.v1.tar+gzip")
        cfg = config["config"]
        cfg.update(User="node", WorkingDir="/app", Cmd=["node", "server/node.mjs"], ExposedPorts={"8080/tcp": {}})
        cfg["Env"] += ["NODE_ENV=production", "PORT=8080"]
        cfg.setdefault("Labels", {}).update({"org.opencontainers.image.base.digest": BASE})
        if commit:
            cfg["Labels"]["org.opencontainers.image.revision"] = commit
        config["rootfs"]["diff_ids"].append("sha256:" + sha(application))
        config.setdefault("history", []).append({"created_by": "Nexo runtime layer (deterministic assembly)"})
        config_path = work / "config"
        config_path.write_bytes(canonical(config))
        manifest = {"schemaVersion": 2, "mediaType": MEDIA + "manifest.v1+json",
                    "config": store(config_path, MEDIA + "config.v1+json"), "layers": [*base_manifest["layers"], app_layer]}
        manifest_path = work / "manifest"
        manifest_path.write_bytes(canonical(manifest))
        image = store(manifest_path, MEDIA + "manifest.v1+json")
        image.update(platform={"os": "linux", "architecture": "amd64"},
                     annotations={"org.opencontainers.image.ref.name": "nexo-router:audited"})
        (layout / "index.json").write_bytes(canonical({"schemaVersion": 2, "manifests": [image]}))
        (layout / "oci-layout").write_text('{"imageLayoutVersion":"1.0.0"}\n')
        app_blob = blobs / app_layer["digest"].split(":")[1]
        apply_layer(app_blob, root)
        smoke = json.loads(sandbox(root, ["node", "--input-type=module", "-e", SMOKE]))
        if smoke["uid"] != 1000:
            raise ValueError("Smoke must execute as nonroot UID 1000 (node)")
        evidence = {"sourceCommit": commit, "dockerfileSha256": recipe, "alpinePackageChecksums": APKS if changed else {}, "removedFromRuntime": removed, "sourceFiles": len(context_files),
                    "sourceInventorySha256": hashlib.sha256(canonical(context_files)).hexdigest(),
                    "baseManifestDigest": BASE, "baseLayers": [x["digest"] for x in base_manifest["layers"]],
                    "appLayerDigest": app_layer["digest"], "runtimeFileHashes": runtime_files,
                    "imageManifestDigest": image["digest"], "configDigest": manifest["config"]["digest"],
                    "platform": "linux/amd64", "user": cfg["User"], "tests": stats, "httpSmoke": smoke}
        (out / "build.json").write_bytes(json.dumps(evidence, indent=2).encode() + b"\n")
        print(image["digest"])


if __name__ == "__main__":
    main()
