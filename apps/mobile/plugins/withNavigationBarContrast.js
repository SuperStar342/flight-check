// Android 10+: stop the system from drawing a translucent "contrast" strip behind the
// gesture bar. React Native asks for that strip unless the theme turns it off, and on
// HyperOS it shows as a light band under the tab bar in dark mode. The tab bar already
// paints its own background into the bottom inset, so the strip is not needed.
const { AndroidConfig, withAndroidStyles } = require('expo/config-plugins');

module.exports = function withNavigationBarContrast(config) {
  return withAndroidStyles(config, (cfg) => {
    cfg.modResults = AndroidConfig.Styles.assignStylesValue(cfg.modResults, {
      add: true,
      parent: AndroidConfig.Styles.getAppThemeGroup(),
      name: 'android:enforceNavigationBarContrast',
      value: 'false',
      targetApi: '29',
    });
    return cfg;
  });
};
