import { chat, replaceConfig, ui } from 'frontend'
import Settings from './Settings.vue'

ui.header.push(Settings)

// 别处保存了设置（包括别的页签），后端推一条 settings:config，这里换上新配置。
const receive = chat.receive
chat.receive = event => {
    if (event.type === 'settings:config') replaceConfig(event.config)
    return receive(event)
}
