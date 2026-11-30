import type { NudgeAPI } from "../preload";
import type { ConfigPatch, NudgeConfig } from "../shared/types";

export async function renderSettings(api: NudgeAPI) {
  const view = await PluginSettings.renderer.registerPluginSettings({
    name: "qwqnt-nudge",
    qwqnt: { name: "Nudge" },
  });

  view.innerHTML = `
    <style>
      .nudge-input{width:120px;padding:4px 8px;border:1px solid var(--border_dark);border-radius:4px;background:transparent;color:var(--text_primary);font-size:13px}
      .nudge-list-input{width:180px}
    </style>
    <setting-section data-title="「戳一戳」">
      <setting-panel>
        <setting-list data-direction="column">
          <setting-item data-direction="row">
            <div>
              <setting-text>自动回戳</setting-text>
              <setting-text data-type="secondary">收到「戳一戳」时自动戳回去</setting-text>
            </div>
            <setting-switch data-path="autoPokeBack.enabled"></setting-switch>
          </setting-item>
          <setting-item data-direction="row">
            <div>
              <setting-text>群聊自动回戳</setting-text>
              <setting-text data-type="secondary">群聊中收到「戳一戳」时自动戳回去</setting-text>
            </div>
            <setting-switch data-path="autoPokeBack.groupEnabled"></setting-switch>
          </setting-item>
          <setting-item data-direction="row">
            <div>
              <setting-text>冷却时间</setting-text>
              <setting-text data-type="secondary">最小回复间隔（ms）</setting-text>
            </div>
            <input class="nudge-input" type="number" data-path="autoPokeBack.cooldown" min="0" max="60000" step="1000">
          </setting-item>
          <setting-item data-direction="row">
            <div>
              <setting-text>最大连续次数</setting-text>
              <setting-text data-type="secondary">防止无限互戳</setting-text>
            </div>
            <input class="nudge-input" type="number" data-path="autoPokeBack.maxConsecutive" min="1" max="50" step="1">
          </setting-item>
          <setting-item data-direction="row">
            <div>
              <setting-text>列表模式</setting-text>
              <setting-text data-type="secondary">黑名单跳过列表内对象，白名单仅回复列表内对象</setting-text>
            </div>
            <setting-select data-path="listMode">
              <setting-option data-value="blacklist" is-selected>黑名单</setting-option>
              <setting-option data-value="whitelist">白名单</setting-option>
            </setting-select>
          </setting-item>
          <setting-item data-direction="row">
            <div>
              <setting-text>群聊白/黑名单</setting-text>
              <setting-text data-type="secondary">群号，英文逗号分隔</setting-text>
            </div>
            <input class="nudge-input nudge-list-input" type="text" data-path="groupList" data-list placeholder="群号">
          </setting-item>
          <setting-item data-direction="row">
            <div>
              <setting-text>用户白/黑名单</setting-text>
              <setting-text data-type="secondary">QQ号，英文逗号分隔</setting-text>
            </div>
            <input class="nudge-input nudge-list-input" type="text" data-path="userList" data-list placeholder="QQ号">
          </setting-item>
          <setting-item data-direction="row">
            <div>
              <setting-text>双击头像「戳一戳」</setting-text>
              <setting-text data-type="secondary">替换默认行为</setting-text>
            </div>
            <setting-switch data-path="doubleClickPoke.enabled"></setting-switch>
          </setting-item>
          <setting-item data-direction="row">
            <div>
              <setting-text>版本</setting-text>
              <setting-text data-type="secondary">qwqnt-nudge</setting-text>
            </div>
            <setting-text data-type="secondary">${__self.meta.packageJson.version}</setting-text>
          </setting-item>
        </setting-list>
      </setting-panel>
    </setting-section>
  `;

  const setConfig = (path: string, value: unknown) => {
    const [section, key] = path.split(".");
    api.setConfig({ [section]: key ? { [key]: value } : value } as ConfigPatch);
  };

  view.addEventListener("click", ({ target }) => {
    const control =
      target instanceof Element &&
      target.closest<HTMLElement>("setting-switch[data-path]");
    if (control)
      setConfig(control.dataset.path!, control.toggleAttribute("is-active"));
  });

  view.addEventListener("change", ({ target }) => {
    if (target instanceof HTMLInputElement && target.dataset.path)
      setConfig(
        target.dataset.path,
        target.hasAttribute("data-list")
          ? target.value.split(/[,\s]+/).filter(Boolean)
          : Number(target.value),
      );
  });

  const select = view.querySelector<HTMLElement>("setting-select")!;
  let applying = false;
  select.addEventListener("selected", (event) => {
    if (!applying)
      setConfig(
        "listMode",
        (event as CustomEvent<{ value: string }>).detail.value,
      );
  });

  const apply = (config: NudgeConfig) => {
    for (const control of view.querySelectorAll<HTMLElement>("[data-path]")) {
      const value = control.dataset
        .path!.split(".")
        .reduce<unknown>(
          (parent, key) => (parent as Record<string, unknown>)[key],
          config,
        );
      if (control === select) {
        const option = select.querySelector<HTMLElement>(
          `setting-option[data-value="${value}"]`,
        );
        if (option && !option.hasAttribute("is-selected")) {
          applying = true;
          option.click();
          applying = false;
        }
      } else if (control instanceof HTMLInputElement)
        control.value = Array.isArray(value) ? value.join(", ") : String(value);
      else control.toggleAttribute("is-active", value === true);
    }
  };
  apply(await api.getConfig());
  api.onConfigChange(apply);
}
