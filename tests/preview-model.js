export const inject = ['llm']

// 仅供隔离的兼容性测试使用。实现 Harness 模型适配器，不发送网络请求。
export function apply(ctx) {
  const model = { provider: 'local-preview', id: 'demo', name: '本地测试', context: { contextWindow: 100000 } }
  ctx.llm.registerAdapter([model.provider], {
    providerInfo: id => ({ id, name: model.name }),
    providerRetryPolicy() {}, imageRequestPricing() {}, imageRequestTarget() {},
    async listModels() { return [model] },
    async resolveModel() { return model },
    async prepareCall() { return { model, stream: this.stream } },
    async *stream(opts) {
      const msg = opts.messages[0]
      let text = '这是一条本地测试回答。'
      if (msg?.source?.kind === 'dsh-prompt-assistant') {
        const input = JSON.parse(msg.content[0].text)
        text = input.draft ? '解释一下' : input.已展示建议 ? '第二条追问' : '能举一个缓存的例子吗？'
      }
      // 给浏览器留出一帧显示运行态，模拟真实模型的首字延迟。
      await new Promise(resolve => setTimeout(resolve, 700))
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'text-delta', index: 0, text }
      yield { type: 'block-end', index: 0, block: { type: 'text', text } }
      yield { type: 'usage', usage: { inputTokens: 10, outputTokens: 20 } }
      yield { type: 'finish', reason: { kind: 'stop' }, replayState: { response: {}, blocks: [{}] } }
    }
  })
}

