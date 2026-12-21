<!-- 会话动作菜单，列表和标签共用。示例 <SessionMenu :item="session" closable />。 -->
<script setup lang="ts">
import { nextTick, ref, useId } from 'vue'
import { KimaButton, KimaIcon, KimaInput } from '@kernel4632/kima'
import '@m3e/web/menu'
import '@m3e/web/dialog'
import type { M3eMenuElement } from '@m3e/web/menu'
import { patchSession, removeSession, type SessionMeta } from './store'

const props = defineProps<{ item: SessionMeta; closable?: boolean }>()
const emit = defineEmits<{ close: [] }>()
const menuId = useId() // 同一会话可同时出现在侧栏和首页，菜单标识按组件生成。
const menu = ref<M3eMenuElement>()
const expanded = ref(false)
const renaming = ref(false)
const renameValue = ref('')
const input = ref<InstanceType<typeof KimaInput>>()
const HOUR = 3600 * 1000

async function openRename() {
    renameValue.value = props.item.title // 编辑草稿只属于当前菜单。
    renaming.value = true
    await nextTick()
    input.value?.focus() // 键盘用户直接进入标题输入框。
}

async function saveRename() {
    const title = renameValue.value.trim() // 空标题留在编辑器中，便于继续输入。
    if (!title) return
    await patchSession(props.item.id, { title })
    renaming.value = false
}
</script>

<template>
    <div class="session-menu" @click.stop @keydown.stop @contextmenu.stop>
        <button
            type="button"
            class="session-menu__trigger"
            data-session-menu
            :aria-label="`${item.title || '新对话'}的更多操作`"
            aria-haspopup="menu"
            :aria-controls="menuId"
            :aria-expanded="expanded"
            @click="menu?.toggle($event.currentTarget as HTMLElement)"
        >
            <KimaIcon icon="mdi:dots-horizontal" :size="18" />
        </button>
        <m3e-menu :id="menuId" ref="menu" @toggle="expanded = menu?.isOpen ?? false">
            <m3e-menu-item @click="openRename">改名</m3e-menu-item>
            <m3e-menu-item @click="patchSession(item.id, { pinned: !item.pinned })">
                {{ item.pinned ? '取消置顶' : '置顶' }}
            </m3e-menu-item>
            <m3e-menu-item><m3e-menu-trigger :for="`${menuId}-hide`">隐藏</m3e-menu-trigger></m3e-menu-item>
            <m3e-menu-item class="danger" @click="removeSession(item.id)">删除</m3e-menu-item>
            <m3e-menu-item v-if="closable" @click="emit('close')">关闭标签</m3e-menu-item>
        </m3e-menu>
        <m3e-menu :id="`${menuId}-hide`">
            <m3e-menu-item @click="patchSession(item.id, { hidden: Date.now() + HOUR })">1 小时</m3e-menu-item>
            <m3e-menu-item @click="patchSession(item.id, { hidden: Date.now() + 4 * HOUR })">4 小时</m3e-menu-item>
            <m3e-menu-item @click="patchSession(item.id, { hidden: Date.now() + 24 * HOUR })">1 天</m3e-menu-item>
            <m3e-menu-item @click="patchSession(item.id, { hidden: 'reply' })">直到回复</m3e-menu-item>
            <m3e-menu-item @click="patchSession(item.id, { hidden: Date.now() + 365 * 24 * HOUR })">永久</m3e-menu-item>
        </m3e-menu>
        <m3e-dialog :open="renaming" dismissible @closed="renaming = false">
            <span slot="header">修改会话标题</span>
            <KimaInput
                ref="input"
                :model-value="renameValue"
                placeholder="会话标题"
                aria-label="会话标题"
                @update:model-value="renameValue = String($event ?? '')"
                @enter="saveRename"
            />
            <div slot="actions" end>
                <KimaButton variant="text" @click="renaming = false">取消</KimaButton>
                <KimaButton variant="filled" :disabled="!renameValue.trim()" @click="saveRename">保存</KimaButton>
            </div>
        </m3e-dialog>
    </div>
</template>

<style scoped>
.session-menu {
    display: flex;
    flex: none;
}
.session-menu__trigger {
    display: grid;
    place-items: center;
    width: 36px;
    height: 40px;
    padding: 0;
    border: 0;
    border-radius: 8px;
    color: var(--kima-on-surface-variant);
    background: transparent;
    cursor: pointer;
}
.session-menu__trigger:hover,
.session-menu__trigger[aria-expanded='true'] {
    background: var(--kima-surface-container-high);
}
.session-menu__trigger:focus-visible {
    outline: 2px solid var(--kima-primary);
    outline-offset: -2px;
}
.danger {
    --m3e-menu-item-color: var(--kima-error);
}
@media (pointer: coarse) {
    .session-menu__trigger {
        width: 44px;
        height: 44px;
    }
}
</style>
