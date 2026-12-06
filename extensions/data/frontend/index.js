/*
数据管理：设置页「数据设置」里的一个分类，地址 #/settings/data。
页面自己画（存储位置、导出、导入），后端 op 在 data/backend.js。
*/
import { Database01Icon } from '@hugeicons/core-free-icons'
import Panel from './Panel.vue'

/** @param {import('agent-extension').App} app */
export default app => {
    app.shell?.pages.add({
        id: 'data',
        parent: 'settings',
        group: '数据设置',
        order: 60,
        tone: 'tertiary',
        icon: Database01Icon,
        title: '数据管理',
        description: '配置的存储位置、导出和导入',
        component: Panel,
    })
}
