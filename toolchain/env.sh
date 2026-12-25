# Source this from anywhere inside the repository before working on H3 Code: pinned Node, pinned pnpm, repo-local vp.
H3_REPO="$(git rev-parse --show-toplevel)"
export PATH="$H3_REPO/node_modules/.bin:$H3_REPO/toolchain/node_modules/.bin:$HOME/.nvm/versions/node/v26.15.1/bin:$PATH"
unset H3_REPO
