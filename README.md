# The Routed Harness

- Pi: v1.10.0 (Node.js v22.24.0, fd, rg on vp-applications)
- Harbor: 0.28.0 (uv tool)
- Adapter: pi (-a pi)

## Install Plugin
mkdir -p /root/.pi/agent/extensions && ln -sfn /root/ha/plugin /root/.pi/agent/extensions/router

## Run Held-Out Tasks
for tid in nesquena__hermes-webui-330_interface pyinfra-dev__pyinfra-1679_interface copier-org__copier-2646 olofk__fusesoc-776_interface sigma67__ytmusicapi-909_interface; do harbor run -t swe-rebench/${tid} -a pi -m google/gemini-3.8-flash --api-key-name GEMINI_API_KEY -k 1; done

## Credit
Built on Harbor (0.28.0), Pi (v1.10.0), and SWE-rebench. Authored in repo: plugin/, policy/policy.json, HELDOUT.md, PREDICTIONS.md, README.md, POLICY.md, DESIGN.md, RESULTS.md, FAILURES.md, CLAIMS.md, KNOWN_GAPS.md, and MEMO.md.
