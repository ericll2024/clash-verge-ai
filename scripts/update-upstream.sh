#!/usr/bin/env bash
set -e

echo "========================================================"
echo "    Clash Verge AI - 上游官方代码安全同步更新助手    "
echo "========================================================"

# 1. 检查未提交文件并暂存
STASHED=0
if ! git diff --quiet || ! git diff --cached --quiet; then
    echo "📦 检测到工作区有未提交的代码，正在自动暂存 (git stash)..."
    git stash push -m "ai-group-auto-stash-$(date +%Y%m%d%H%M%S)"
    STASHED=1
fi

# 2. 确定上游 remote（优先 upstream，其次 origin）
REMOTE="upstream"
if ! git remote get-url upstream >/dev/null 2>&1; then
    if git remote get-url origin | grep -q "clash-verge-rev"; then
        REMOTE="origin"
    else
        echo "🔗 未找到 upstream remote，正在自动添加官方上游仓库..."
        git remote add upstream https://github.com/clash-verge-rev/clash-verge-rev.git
        REMOTE="upstream"
    fi
fi

CURRENT_BRANCH=$(git branch --show-current)
echo "🌿 当前分支: $CURRENT_BRANCH"
echo "🔄 正在从上游仓库拉取最新变更 (git fetch $REMOTE)..."
git fetch "$REMOTE"

# 判断上游主分支是 dev 还是 main
UPSTREAM_BRANCH="$REMOTE/dev"
if ! git rev-parse --verify "$REMOTE/dev" >/dev/null 2>&1; then
    UPSTREAM_BRANCH="$REMOTE/main"
fi

echo "🚀 正在将最新上游代码 ($UPSTREAM_BRANCH) 变基 (rebase) 到当前分支..."
if git rebase "$UPSTREAM_BRANCH"; then
    echo "✅ 成功无缝合并上游最新代码！"
else
    echo "⚠️ 自动合并遇到冲突。"
    echo "💡 提示：所有 AI 功能核心代码都在独立文件中，如果发生小冲突，只需保留当前分支内容。"
    echo "   或者执行取消变基后重新应用补丁："
    echo "   git rebase --abort"
    echo "   git apply patches/ai-group-feature.patch"
    exit 1
fi

# 3. 恢复工作区修改
if [ "$STASHED" -eq 1 ]; then
    echo "📥 正在恢复之前未提交的修改..."
    git stash pop || true
fi

# 4. 自动刷新独立 Patch 备份文件
echo "💾 正在自动更新 patches/ai-group-feature.patch 备份..."
mkdir -p patches
git diff "$UPSTREAM_BRANCH" > patches/ai-group-feature.patch 2>/dev/null || true

echo "========================================================"
echo "🎉 上游代码同步完成！您的【AI 分组】与【IPPure 检测】功能已完整保留。"
echo "========================================================"
