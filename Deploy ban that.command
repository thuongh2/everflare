#!/bin/bash
# Bấm đúp để đưa cửa hàng lên Cloudflare (production). Mọi bước nằm trong worker/deploy.mjs.
cd "$(dirname "$0")/worker" || exit 1
if ! command -v node >/dev/null; then echo "Máy chưa có Node.js. Cài bản LTS tại https://nodejs.org rồi bấm lại."; else node deploy.mjs production; fi
echo; read -r -p "Nhấn Enter để đóng."
