<!--
审批卡片：每个等审批的工具调用一张，纵向排列，基座把它们渲染在输入岛上方。
工具名加粗，参数预览可展开查看完整 JSON，允许 / 拒绝两个按钮。
点完不马上删卡片：等后端推 approve:resolved 再删，所有打开的页面一起消失；
后端说没有这条审批（比如后端重启过）时卡片已无效，直接移除。
-->
<script setup lang="ts">
import { KimaButton } from '@kernel4632/kima'
import { approvals } from './index'

function remove(toolCallId: string) {
    const index = approvals.findIndex(item => item.toolCallId === toolCallId)
    if (index !== -1) approvals.splice(index, 1)
}

async function decide(toolCallId: string, allow: boolean) {
    const response = await fetch('/api/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ toolCallId, allow }),
    })
    if (!response.ok) remove(toolCallId) // 后端没有这条审批：卡片已无效
}

// 参数预览：JSON 截到 120 字符，完整内容在展开区显示。
function preview(input: unknown) {
    const text = JSON.stringify(input)
    if (text == null) return '（没有参数）'
    return text.length > 120 ? `${text.slice(0, 120)}…` : text
}
</script>

<template>
    <div v-if="approvals.length" class="approvals">
        <div v-for="item in approvals" :key="item.toolCallId" class="card">
            <div class="card__info">
                <span class="card__name">运行工具 {{ item.toolName }}</span>
                <details class="card__parameters">
                    <summary class="card__preview">查看参数 · {{ preview(item.input) }}</summary>
                    <pre class="card__input">{{ JSON.stringify(item.input, null, 2) ?? '（没有参数）' }}</pre>
                </details>
            </div>
            <div class="card__actions">
                <KimaButton variant="filled" title="允许" @click="decide(item.toolCallId, true)">允许</KimaButton>
                <KimaButton variant="filled" danger title="拒绝" @click="decide(item.toolCallId, false)"
                    >拒绝</KimaButton
                >
            </div>
        </div>
    </div>
</template>

<style scoped>
.approvals {
    display: flex;
    flex-direction: column;
    gap: 8px;
}

/* 和输入岛同一种容器：kima 底色 + 容器级大圆角。 */
.card {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 12px 10px 16px;
    border: 1px solid var(--kima-outline-variant);
    border-radius: 28px;
    background: var(--kima-surface-container);
}

.card__info {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
}

.card__name {
    font-weight: 600;
    color: var(--kima-on-surface);
    overflow-wrap: anywhere;
}

.card__parameters {
    min-width: 0;
}

.card__input {
    max-height: 240px;
    margin: 6px 0 0;
    overflow: auto;
    font-family: ui-monospace, 'Cascadia Mono', Consolas, monospace;
    font-size: 12px;
    color: var(--kima-on-surface-variant);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
}

.card__preview {
    list-style-position: inside;
    padding-block: 10px;
    font-size: 14px;
    color: var(--kima-on-surface-variant);
    max-width: 100%;
    overflow: hidden;
    cursor: pointer;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.card__preview:focus-visible {
    outline: 2px solid var(--kima-primary);
    outline-offset: 2px;
    border-radius: 4px;
}

.card__actions {
    display: flex;
    gap: 8px;
}

@media (max-width: 520px) {
    .card {
        align-items: stretch;
        flex-direction: column;
        gap: 8px;
    }

    .card__name {
        overflow-wrap: anywhere;
    }

    .card__actions {
        justify-content: flex-end;
    }
}
</style>
