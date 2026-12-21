/*
设置项的写法。每个模组可以放一个 config.ts，默认导出一个 Section：
    export default { label: '时钟', fields: { format: { type: 'select', label: '格式', options: [...] } } }
值存在 config.json 里和模组同名的那一块（时钟模组就是 config.clock）。

字段类型：
    string / secret / text   一行文字 / 密码 / 多行文字
    number / boolean         数字 / 开关
    select                   下拉框；options 可以是数组，也可以是函数（拿整份草稿算出选项）
    object                   一组字段，值是对象
    list                     可以重复添加的条目。templates 是几种模板，新增时选一种，按默认值复制一条，
                             条目上记着 template 是哪种；actions 是列表上方的按钮，里面可以写任何逻辑
    custom                   换成自己写的 Vue 组件，用 v-model 读写值

Section<Shape> 可以带一个类型参数：写了以后，字段名必须是 Shape 里真有的名字，
object 的子字段也按 Shape 里对应那一块检查。对接别人定义的配置（比如 agent-core 的 Config）时用它，对方改名类型检查就报错。
*/

import type { Component } from 'vue'

export type Values = Record<string, any>

export interface Option {
    value: string
    label?: string
}

interface Base {
    label: string
    hint?: string
}

export type Field<Value = any> =
    | (Base & { type: 'string' | 'secret' | 'text'; default?: string })
    | (Base & { type: 'number'; default?: number; min?: number; max?: number; step?: number })
    | (Base & { type: 'boolean'; default?: boolean })
    | (Base & {
          type: 'select'
          default?: string
          options: Option[] | ((root: Values) => Option[] | Promise<Option[]>)
      })
    | (Base & { type: 'object'; fields: Fields<NonNullable<Value>> })
    | (Base & { type: 'list'; templates: Record<string, Template>; actions?: Action[] })
    | (Base & { type: 'custom'; component: Component })

export type Fields<Shape = Values> = { [Key in keyof Shape]?: Field<Shape[Key]> }

export interface Template {
    label: string
    fields: Fields
    title?: (item: Values) => string
}

export interface Action {
    label: string
    // list 是这个列表本身（直接改它），parent 是列表所在的对象，root 是整份草稿。
    run: (context: { list: Values[]; parent: Values; root: Values }) => unknown
}

export interface Section<Shape = Values> {
    label: string
    fields: Fields<Shape>
}

// 按模板新建一条：填好默认值，子列表给空数组，分组给空对象。
export function create(key: string, template: Template): Values {
    return { template: key, ...defaults(template.fields) }
}

// 取一个子块，没有就用 empty（{} 或 []）建好：设置页拿分组、子字段、列表时用，保证拿到的永远是对象或数组。
export function ensure(values: Values, key: string, empty: unknown) {
    values[key] ??= empty
    return values[key]
}

function defaults(fields: Fields): Values {
    const out: Values = {}
    for (const [name, field] of Object.entries(fields) as [string, Field][]) {
        if ('default' in field && field.default !== undefined) out[name] = field.default
        else if (field.type === 'list') out[name] = []
        else if (field.type === 'object') out[name] = defaults(field.fields)
    }
    return out
}
