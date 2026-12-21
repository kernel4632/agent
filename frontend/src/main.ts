/*
前端入口：挂载应用，连上后端推送（规则见 stream.ts）。
*/
import { createApp } from 'vue'
import App from './App.vue'
import { connect } from './stream'

createApp(App).mount('#app')
connect()
