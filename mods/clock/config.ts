// 时钟模组的设置：存在 config.json 的 clock 里。设置模组照着它画表单。
export default {
    label: '时钟',
    fields: {
        format: {
            type: 'select',
            label: '顶栏显示格式',
            default: 'HH:mm:ss',
            options: [
                { value: 'HH:mm:ss', label: '时:分:秒' },
                { value: 'HH:mm', label: '时:分' },
            ],
        },
    },
}
