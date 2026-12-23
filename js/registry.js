/* 小工具插件注册表：以后每写一个新功能，只需往这里增加一条配置即可出现在轻匣首页 */
(function () {
  window.Toolbox = window.Toolbox || {};

  window.Toolbox.Registry = [
    {
      id: 'ledger',
      name: '轻账',
      shortName: '轻账',
      desc: '无感识别收支，内含「惜物」算日均成本',
      icon: 'wallet',
      color: '#0F9D7A',
      bg: '#E6F7F2',
      route: 'ledger'
    },
    {
      id: 'adskip',
      name: '净屏',
      shortName: '净屏',
      desc: '自动跳过开屏广告，支持分应用规则与 GKD 订阅',
      icon: 'skip',
      color: '#0D9488',
      bg: '#E6F6F5',
      route: 'adskip'
    },
    {
      id: 'quota',
      name: '时额',
      shortName: '时额',
      desc: '实时查看 Antigravity 与 Codex 5小时及周额度',
      icon: 'gauge',
      color: '#4F46E5',
      bg: '#EEF2FF',
      route: 'quota'
    }
  ];
})();
