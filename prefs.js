import Gio from "gi://Gio";
import GLib from "gi://GLib";
import GObject from "gi://GObject";
import Gtk from "gi://Gtk";
import Adw from "gi://Adw";
import { ExtensionPreferences } from "resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js";
import { gettext as _ } from "resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js";
import { Utils } from "./prefsUtils.js";

let gSettings = null;

function reloadExtension() {
  gSettings.get_boolean("reload-signal")
    ? gSettings.set_boolean("reload-signal", false)
    : gSettings.set_boolean("reload-signal", true);
}

function reloadApplicationProfiles() {
  gSettings.get_boolean("reload-profiles-signal")
    ? gSettings.set_boolean("reload-profiles-signal", false)
    : gSettings.set_boolean("reload-profiles-signal", true);
}

function getKeyMetadata(settings, keyName) {
  const schema = settings.settings_schema;

  if (!schema || !schema.has_key(keyName)) {
    return null;
  }

  const keyObj = schema.get_key(keyName);
  const [rangeType, rangeVariant] = keyObj.get_range().unpack();

  return {
    name: keyObj.get_name(),
    summary: keyObj.get_summary() ?? keyName,
    description: keyObj.get_description() ?? "",
    type: keyObj.get_value_type().dup_string(),
    defaultValue: keyObj.get_default_value().deepUnpack(),
    currentValue: settings.get_value(keyName).deepUnpack(),
    range: {
      type: rangeType, // 'type', 'range' (min/max) o 'enum' (lista de opciones)
      values: rangeVariant.deepUnpack(),
    },
  };
}

const ApplicationItem = GObject.registerClass(
  {
    GTypeName: "ReNotificationCenterApplicationItem",
    Properties: {
      "app-info": GObject.ParamSpec.object(
        "app-info",
        "app-info",
        "Application information",
        GObject.ParamFlags.READWRITE,
        Gio.AppInfo,
      ),
      name: GObject.ParamSpec.string("name", "name", "Application name", GObject.ParamFlags.READWRITE, ""),
      icon: GObject.ParamSpec.object("icon", "icon", "Application icon", GObject.ParamFlags.READWRITE, Gio.Icon),
    },
  },
  class ApplicationItem extends GObject.Object {
    constructor(appInfo, name, icon) {
      super({
        "app-info": appInfo,
        name: name,
        icon: icon,
      });
    }
  },
);

const PrefsForAppList = GObject.registerClass(
  class PrefsForAppList extends Adw.PreferencesPage {
    constructor(utils, settings) {
      super();

      this.selectedIndex = -1;
      this._utils = utils;
      this._settings = settings;

      this._displayPrefs();
    }

    _displayPrefs() {
      const settingsGroup = this.createSettingsGroup();
      this.createActionForBanner(settingsGroup);
      this.createToggleRunScripts(settingsGroup);

      const scriptGroup = this.createScriptGroup();
      this.createAreaIcon(scriptGroup);
      this.createPathScript(scriptGroup);
      this.createClearAndSetButtons(scriptGroup);

      const containerGroup = new Adw.PreferencesGroup();
      const mainContainer = this.createContainerGrid(scriptGroup);
      containerGroup.add(mainContainer);
      this.refreshList();

      this.add(settingsGroup);
      this.add(containerGroup);
    }

    createContainerGrid(scriptGroup) {
      const containerGrid = new Gtk.Grid({
        column_spacing: 8,
        row_spacing: 16,
        hexpand: true,
        vexpand: false,
        margin_top: 32,
        css_classes: ["card"],
      });

      const leftColumnBox = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 0,
        hexpand: false,
        vexpand: false,
        margin_top: 16,
        margin_start: 8,
        margin_bottom: 8,
      });

      const centerColumnBox = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 0,
        hexpand: false,
        vexpand: true,
        margin_top: 32,
        margin_bottom: 32,
        css_classes: ["frame"],
      });

      const rightColumnBox = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 0,
        hexpand: false,
        vexpand: false,
        margin_top: 16,
        margin_end: 8,
        margin_bottom: 8,
      });

      leftColumnBox.append(this.createApplicationsGroup());
      leftColumnBox.append(this.makeList());
      leftColumnBox.append(this.createAddAndRemoveButtons());
      rightColumnBox.append(scriptGroup);

      containerGrid.attach(leftColumnBox, 0, 0, 1, 1);
      containerGrid.attach(centerColumnBox, 1, 0, 1, 1);
      containerGrid.attach(rightColumnBox, 2, 0, 1, 1);

      return containerGrid;
    }

    createApplicationsGroup() {
      return this._utils.createPreferencesGroup({
        title: _("Application List"),
        description: _("Add or remove apps from the list."),
      });
    }

    createSettingsGroup() {
      return this._utils.createPreferencesGroup({
        title: _("For all apps on the list"),
        description: _("Apply these settings to all apps in the list."),
      });
    }

    createScriptGroup() {
      const data = {
        title: _("For selected app"),
        description: _("Select an app from the list to set up a script."),
        label: _("Browse"),
      };

      const group = this._utils.createPreferencesGroup(data);

      this.browseButton = this._utils.createButtonWithContent(data.label);
      this.browseButton.connect("clicked", () => this._fileManagementDialogWindow(0));

      this._utils.createGroupWithSuffix(group, this.browseButton);
      return group;
    }

    createAddAndRemoveButtons() {
      const data = {
        lblPrefix: _("Add"),
        lblSuffix: _("Remove"),
      };

      const actionRow = this._utils.createActionRowWithPrefixAndSuffix(data);
      actionRow.btnLeft.connect("clicked", () => this.addApp());
      actionRow.btnRight.connect("clicked", () => this.removeApp());
      return actionRow.row;
    }

    createActionForBanner(group) {
      const keyData = getKeyMetadata(this._settings, "for-list");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
        type: keyData.type,
        items: ["none", "count", "banner", "both"],
        model: [_("Show them"), _("Show counts only"), _("Show banner only"), _("Ignore them")],
      };

      const comboRow = this._utils.createComboRow(data);

      comboRow.connect("notify::selected", () => {
        this._settings.set_string(data.name, data.items[comboRow.selected]);
        this._settings.get_strv("application-list").forEach(function (application) {
          this._setNotificationBannerPolicy(
            "/org/gnome/desktop/notifications/application/" +
              application
                .toLowerCase()
                .replace(/[^a-z0-9-]/g, "-")
                .replace(/--+/g, "-")
                .substring(0, application.length - 8) +
              "/",
            comboRow.selected,
          );
        }, this);
        reloadApplicationProfiles();
      });

      group.add(comboRow);
    }

    createToggleRunScripts(group) {
      const keyData = getKeyMetadata(this._settings, "run-script");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
      };

      const switchRow = this._utils.createSwitchRow(data);
      switchRow.connect("notify::active", () => {
        this._settings.set_boolean(data.name, switchRow.active);
        reloadExtension();
      });
      group.add(switchRow);
    }

    createAreaIcon(group) {
      this.defaultIcon = new Gio.ThemedIcon({ name: "application-x-addon-symbolic" });

      this.appIcon = new Gtk.Image({
        gicon: this.defaultIcon,
        pixel_size: 96,
        css_classes: ["icon-dropshadow"],
      });

      this.appLabel = new Gtk.Label({
        label: _("No application selected"),
        wrap: true,
        hexpand: true,
        xalign: 1,
        halign: Gtk.Align.CENTER,
      });

      const widgets = {
        appLabel: this.appLabel,
        appIcon: this.appIcon,
      };

      const preferencesRow = this._utils.createPreferencesRow(widgets);

      group.add(preferencesRow);
    }

    createPathScript(group) {
      const data = {
        title: _("Select the file location"),
        text: _("/home/Documents/"),
        sensitive: false,
      };
      this.scriptLocation = this._utils.createEntryRow(data);

      this.scriptLocation.connect("notify::text", () => {
        if (this.scriptLocation.text != "") {
          this.setButton.sensitive = true;
          this.clearButton.sensitive = true;
        } else {
          this.setButton.sensitive = false;
          this.clearButton.sensitive = false;
        }
      });

      group.add(this.scriptLocation);
    }

    createClearAndSetButtons(group) {
      const data = {
        lblPrefix: _("Clear"),
        lblSuffix: _("Set"),
      };

      const actionRow = this._utils.createActionRowWithPrefixAndSuffix(data);

      this.clearButton = actionRow.btnLeft;
      this.clearButton.connect("clicked", () => {
        if (this.selectedIndex > -1) {
          let scriptList = this._settings.get_strv("script-list");
          this.scriptLocation.text = "";
          scriptList[this.selectedIndex] = "";
          this._settings.set_strv("script-list", scriptList);
        }
      });

      this.setButton = actionRow.btnRight;
      this.setButton.connect("clicked", () => {
        if (this.selectedIndex > -1) {
          let scriptList = this._settings.get_strv("script-list");
          scriptList[this.selectedIndex] = this.scriptLocation.text;
          this._settings.set_strv("script-list", scriptList);
        }
      });

      group.add(actionRow.row);
    }

    _getStringslist() {
      return {
        applicationList: this._settings.get_strv("application-list"),
        nameList: this._settings.get_strv("name-list"),
        scriptList: this._settings.get_strv("script-list"),
      };
    }

    _setStringslist(applicationList, nameList, scriptList) {
      const listKeys = [
        { key: "application-list", value: applicationList },
        { key: "name-list", value: nameList },
        { key: "script-list", value: scriptList },
      ];
      listKeys.forEach((item) => {
        if (item.value) {
          this._settings.set_strv(item.key, item.value);
        }
      });
    }

    appViewChange() {
      const { applicationList, nameList, scriptList } = this._getStringslist();
      const selectedItem = this._selection.get_selected_item();
      this.selectedIndex = selectedItem ? applicationList.indexOf(selectedItem.app_info.get_id()) : -1;

      if (this.selectedIndex >= 0) {
        this.scriptLocation.text = scriptList[this.selectedIndex];
        this.scriptLocation.sensitive = true;
        this.browseButton.sensitive = true;
        this.appIcon.gicon = selectedItem.icon;
        this.appLabel.label = [_("Custom script location for"), nameList[this.selectedIndex]].join(" ");
      } else {
        this.scriptLocation.text = "";
        this.scriptLocation.sensitive = false;
        this.browseButton.sensitive = false;
        this.appIcon.gicon = this.defaultIcon;
        this.appLabel.label = _("No application selected");
      }

      this.setButton.sensitive = false;
    }

    makeList() {
      this._store = Gio.ListStore.new(ApplicationItem);

      this._selection = new Gtk.SingleSelection({
        model: this._store,
      });

      this._selection.connect("notify::selected-item", () => {
        this.appViewChange();
      });

      const factory = new Gtk.SignalListItemFactory();

      factory.connect("setup", (factory, listItem) => {
        const row = new Gtk.Box({
          orientation: Gtk.Orientation.HORIZONTAL,
          spacing: 8,
        });

        const icon = new Gtk.Image({
          pixel_size: 32,
          margin_top: 6,
          margin_bottom: 6,
          margin_start: 6,
          css_classes: ["lowres-icon"],
        });

        const name = new Gtk.Label({
          xalign: 0,
          margin_top: 6,
          margin_bottom: 6,
          margin_end: 6,
          hexpand: true,
        });

        row.append(icon);
        row.append(name);

        listItem.set_child(row);
      });

      factory.connect("bind", (factory, listItem) => {
        const item = listItem.get_item();
        const row = listItem.get_child();
        const icon = row.get_first_child();
        const name = icon.get_next_sibling();

        icon.set_from_gicon(item.icon);
        name.set_text(item.name);
      });

      const listView = new Gtk.ListView({
        model: this._selection,
        factory: factory,
        hexpand: true,
        vexpand: true,
        halign: Gtk.Align.FILL,
        css_classes: ["card"],
      });

      const listBox = new Gtk.ScrolledWindow({
        hexpand: true,
        vexpand: true,
        child: listView,
        css_classes: ["background"],
      });

      return listBox;
    }

    refreshList() {
      this._store.remove_all();

      const { applicationList, nameList, scriptList } = this._getStringslist();

      for (let i = 0; i < applicationList.length; i++) {
        const appInfo = Gio.DesktopAppInfo.new(applicationList[i]);

        if (appInfo === null) {
          applicationList.splice(i, 1);
          nameList.splice(i, 1);
          scriptList.splice(i, 1);
          i--;
        } else {
          const item = new ApplicationItem(appInfo, nameList[i], appInfo.get_icon());
          this._store.append(item);
        }
      }
      this._setStringslist(applicationList, nameList, scriptList);
    }

    addApp() {
      const dialog = new Gtk.Dialog({
        title: _("Choose an application"),
        transient_for: this.get_native(),
        use_header_bar: true,
        modal: true,
      });

      dialog._appChooser = new Gtk.AppChooserWidget({
        content_type: "text/plain",
        show_all: true,
        margin_top: 5,
        margin_end: 5,
        margin_bottom: 5,
        margin_start: 5,
        vexpand: true,
      });

      dialog.set_default_response(Gtk.ResponseType.OK);
      dialog.add_button(_("Cancel"), Gtk.ResponseType.CANCEL);
      dialog.add_button(_("Add"), Gtk.ResponseType.OK);

      const hbox = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        hexpand: true,
        vexpand: true,
      });

      hbox.append(dialog._appChooser);
      dialog.get_content_area().append(hbox);

      dialog.connect("response", (dialog, id) => {
        if (id != Gtk.ResponseType.OK) {
          dialog.close();
          return;
        }

        const appInfo = dialog._appChooser.get_app_info();
        if (!appInfo) {
          return;
        }

        const { applicationList, nameList, scriptList } = this._getStringslist();

        if (applicationList.indexOf(appInfo.get_id()) >= 0) {
          dialog.close();
          return;
        }

        applicationList.push(appInfo.get_id());
        nameList.push(appInfo.get_name());
        scriptList.push("");
        this._setStringslist(applicationList, nameList, scriptList);

        const item = new ApplicationItem(appInfo, appInfo.get_name(), appInfo.get_icon());

        this._store.append(item);
        reloadApplicationProfiles();
        dialog.close();
      });

      dialog.present();
    }

    removeApp() {
      const selectedItem = this._selection.get_selected_item();

      if (selectedItem !== null) {
        const { applicationList, nameList, scriptList } = this._getStringslist();

        const appInfo = selectedItem.app_info;
        const index = applicationList.indexOf(appInfo.get_id());

        if (index >= 0) {
          applicationList.splice(index, 1);
          nameList.splice(index, 1);
          scriptList.splice(index, 1);

          this._setStringslist(applicationList, nameList, scriptList);
          this.selectedIndex = -1;

          const position = this._selection.get_selected();
          this._store.remove(position);
        }
      }

      this.appViewChange();
      reloadApplicationProfiles();
    }

    _fileManagementDialogWindow(action) {
      const fileFormats = new Gtk.FileFilter();
      const dialog = new Gtk.FileChooserDialog({
        title: _("Choose a Script file"),
        action: action,
        filter: fileFormats,
        transient_for: this.get_native(),
        use_header_bar: true,
        modal: true,
      });

      fileFormats.add_pattern("*.sh");
      dialog.add_button(_("Set"), Gtk.ResponseType.OK);
      dialog.add_button(_("Cancel"), Gtk.ResponseType.CANCEL);
      dialog.present();

      dialog.connect("response", (dialog, id) => {
        if (id === Gtk.ResponseType.OK) {
          const file = dialog.get_file();

          if (file !== null) {
            this.scriptLocation.text = file.get_path();
          }
        }
        dialog.close();
        return;
      });
    }

    _setNotificationBannerPolicy(caninicalizedNameWithPath, value) {
      switch (value) {
        case 0:
        case 2:
          new Gio.Settings({
            schema_id: "org.gnome.desktop.notifications.application",
            path: caninicalizedNameWithPath,
          }).set_boolean("show-banners", true);
          break;
        default:
          new Gio.Settings({
            schema_id: "org.gnome.desktop.notifications.application",
            path: caninicalizedNameWithPath,
          }).set_boolean("show-banners", false);
      }
    }
  },
);

const PrefsForAbout = GObject.registerClass(
  class PrefsForAbout extends Adw.PreferencesPage {
    constructor(utils, path, metadata, settings) {
      super();
      this._utils = utils;
      this._extensionPath = path;
      this._metadata = metadata;
      this._settings = settings;

      this._displayPrefs();
    }

    _displayPrefs() {
      const aboutGroup = this._utils.createBlankPreferencesGroup();
      this.createImageRow(aboutGroup);

      const infoGroup = this.createInfoGroup();
      this.createInformationRow(infoGroup);

      const resetGroup = this.createResetGroup();
      this.createResetRow(resetGroup);

      const supportGroup = this.createSupportGroup();
      this.createSupportRow(supportGroup);
      this.createHelpRow(supportGroup);

      this.add(aboutGroup);
      this.add(infoGroup);
      this.add(resetGroup);
      this.add(supportGroup);
    }

    createInfoGroup() {
      const data = {
        title: _("Information"),
        description: _("Get all the official documentation."),
      };
      return this._utils.createPreferencesGroup(data);
    }

    createResetGroup() {
      const data = {
        title: _("Reset preferences"),
        description: _("Restore the extension's settings to their default values."),
      };
      return this._utils.createPreferencesGroup(data);
    }

    createSupportGroup() {
      const data = {
        title: _("Support and Help"),
        description: _("Report a problem or request help."),
      };
      return this._utils.createPreferencesGroup(data);
    }

    createImageRow(group) {
      const extensionIcon = new Gtk.Image({
        file: GLib.build_filenamev([this._extensionPath, "eicon.png"]),
        pixel_size: 96,
        margin_bottom: 6,
        halign: Gtk.Align.CENTER,
      });

      const extensionName = new Gtk.Label({
        label: _(this._metadata.name),
        halign: Gtk.Align.CENTER,
        css_classes: ["title-1"],
      });

      const extensionDescription = new Gtk.Label({
        label: _(this._metadata.description),
        halign: Gtk.Align.CENTER,
        justify: Gtk.Justification.CENTER,
        wrap: true,
        max_width_chars: 60,
        width_chars: 45,
      });

      const versionOthers = new Gtk.Label({
        label: [_("Version:"), this._metadata["version-name"], " • ", _("License:"), "GPL-3.0"].join(" "),
        css_classes: ["caption-heading", "dim-label"],
        margin_top: 4,
      });

      const widgets = {
        sensitive: true,
        appLabel: extensionName,
        appVersion: versionOthers,
        appIcon: extensionIcon,
        appDescription: extensionDescription,
      };

      const preferencesRow = this._utils.createPreferencesRow(widgets);

      group.add(preferencesRow);
    }

    createInformationRow(group) {
      const data = {
        title: _("Github Repository"),
        subtitle: _("Go to the extension's developer page."),
        icon: "application-rss+xml-symbolic",
        active: true,
        link: this._metadata.url,
      };

      const linkRow = this._utils.createLinkRow(data);

      group.add(linkRow);
    }

    createResetRow(group) {
      const data = {
        title: _("Reset preferences"),
        subtitle: _("Reset RE: Notification Center Extension."),
        label: _("Reset settings"),
        icon: "preferences-other-symbolic",
      };

      const resetRow = new Adw.ActionRow({
        title: data.title,
        subtitle: data.subtitle,
        icon_name: data.icon,
      });

      const resetButton = new Gtk.Button({
        label: data.label,
        valign: Gtk.Align.CENTER,
        css_classes: ["destructive-action"],
      });

      resetButton.connect("clicked", () => {
        this._showResetDialog(resetButton.get_root());
      });

      resetRow.add_suffix(resetButton);

      group.add(resetRow);
    }

    createSupportRow(group) {
      const data = {
        title: _("Generate a report"),
        subtitle: _("Found an issue, and I think I\u2019ve got a fix."),
        icon: "view-pin-symbolic",
        active: true,
        link: "https://github.com/MGueL-CR/re-notification-center/issues/new",
      };

      const linkRow = this._utils.createLinkRow(data);

      group.add(linkRow);
    }

    createHelpRow(group) {
      const data = {
        title: _("Get Help"),
        subtitle: _("Ask about a problem with the extension."),
        icon: "audio-headset-symbolic",
        active: true,
        link: "https://github.com/MGueL-CR/re-notification-center/issues",
      };

      const linkRow = this._utils.createLinkRow(data);

      group.add(linkRow);
    }

    _showResetDialog(parent) {
      const dialog = new Adw.MessageDialog({
        heading: _("Reset preferences?"),
        body: _("This will discard your current configuration and restore the default preferences."),
        transient_for: parent,
        modal: true,
      });

      dialog.add_response("cancel", _("Cancel"));
      dialog.add_response("reset", _("Reset"));
      dialog.set_response_appearance("reset", Adw.ResponseAppearance.DESTRUCTIVE);
      dialog.set_default_response("cancel");
      dialog.set_close_response("cancel");

      dialog.connect("response", (dialog, response) => {
        if (response !== "reset") return;

        const listKeys = this._settings.list_keys();
        const keysToReset = listKeys.filter((key) => !["reload-signal", "reload-profiles-signal"].includes(key));

        for (const key of keysToReset) {
          this._settings.reset(key);
        }

        reloadExtension();

        const confirmationDialog = new Adw.MessageDialog({
          heading: _("Preferences reset"),
          body: _("All preferences have been restored to their default values."),
          transient_for: parent,
          modal: true,
        });

        confirmationDialog.connect("response", () => {
          parent.close();
        });

        confirmationDialog.add_response("ok", _("OK"));
        confirmationDialog.set_default_response("ok");
        confirmationDialog.set_close_response("ok");
        confirmationDialog.present();
      });

      dialog.present();
    }
  },
);

const PrefsForCalendar = GObject.registerClass(
  class PrefsForCalendar extends Adw.PreferencesPage {
    constructor(utils, settings) {
      super();

      this._utils = utils;
      this._settings = settings;

      this._displayPrefs();
    }

    _displayPrefs() {
      const sectionsGroup = this.createSectionGroup();
      this.hideClocksSection(sectionsGroup);
      this.hideWeatherSection(sectionsGroup);
      this.hideDateSection(sectionsGroup);

      const settingsGroup = this.createSettingsCalendarGroup();
      this.changePositionEventsListOption(settingsGroup);
      this.changePositionCalendarOption(settingsGroup);
      this.showAlwaysEventsListOption(settingsGroup);
      this.showSpacesOption(settingsGroup);
      this.applyCalendarTransparency(settingsGroup);

      this.add(settingsGroup);
      this.add(sectionsGroup);
    }

    _triggerEvent(switchRow, data) {
      switchRow.connect("notify::active", () => {
        this._settings.set_boolean(data.name, switchRow.active);
        reloadExtension();
      });
    }

    createSectionGroup() {
      return this._utils.createPreferencesGroup({
        title: _("Calendar Panel Sections"),
        description: _("Customize the Calendar panel to display clocks, weather, and date sections."),
      });
    }

    hideClocksSection(group) {
      const keyData = getKeyMetadata(this._settings, "hide-clock-section");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
      };

      const switchRow = this._utils.createSwitchRow(data);
      this._triggerEvent(switchRow, data);

      group.add(switchRow);
    }

    hideWeatherSection(group) {
      const keyData = getKeyMetadata(this._settings, "hide-weather-section");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
      };

      const switchRow = this._utils.createSwitchRow(data);
      this._triggerEvent(switchRow, data);

      group.add(switchRow);
    }

    hideDateSection(group) {
      const keyData = getKeyMetadata(this._settings, "hide-date-section");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
      };

      const switchRow = this._utils.createSwitchRow(data);
      this._triggerEvent(switchRow, data);

      group.add(switchRow);
    }

    createSettingsCalendarGroup() {
      return this._utils.createPreferencesGroup({
        title: _("Calendar settings"),
        description: _("Customize the Calendar settings."),
      });
    }

    changePositionEventsListOption(group) {
      const keyData = getKeyMetadata(this._settings, "events-position");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
        type: keyData.type,
        items: ["dontshow", "below", "beside"],
        model: [_("Only In Notification Center") + "  ", _("Below Calendar"), _("Beside Calendar")],
      };

      const comboRow = this._utils.createComboRow(data);
      comboRow.connect("notify::selected", () => {
        this._settings.set_string(data.name, data.items[comboRow.selected]);
        reloadExtension();
      });

      group.add(comboRow);
    }

    changePositionCalendarOption(group) {
      const keyData = getKeyMetadata(this._settings, "calendar-on-left");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
      };

      const switchRow = this._utils.createSwitchRow(data);
      this._triggerEvent(switchRow, data);

      group.add(switchRow);
    }

    showAlwaysEventsListOption(group) {
      const keyData = getKeyMetadata(this._settings, "show-events-section-if-empty");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
        type: keyData.type,
      };

      const switchRow = this._utils.createSwitchRow(data);
      this._triggerEvent(switchRow, data);

      group.add(switchRow);
    }

    showSpacesOption(group) {
      const keyData = getKeyMetadata(this._settings, "autohide-space-beside-calendar");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
      };

      const switchRow = this._utils.createSwitchRow(data);
      this._triggerEvent(switchRow, data);

      group.add(switchRow);
    }

    applyCalendarTransparency(group) {
      const keyData = getKeyMetadata(this._settings, "calendar-transparency");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
      };

      const transparencySwitch = this._utils.createSwitchRow(data);
      transparencySwitch.connect("notify::active", () => {
        this._settings.set_boolean(data.name, transparencySwitch.active);
        reloadExtension();
      });

      group.add(transparencySwitch);
    }
  },
);

const PrefsForIndicator = GObject.registerClass(
  class PrefsForIndicator extends Adw.PreferencesPage {
    constructor(utils, settings) {
      super();

      this._utils = utils;
      this._settings = settings;

      this._displayPrefs();
    }

    _displayPrefs() {
      const settingsGroup = this.createSettingsGroup();
      this.indicatorPositionSettings(settingsGroup);
      this.indicatorIndexSettings(settingsGroup);
      this.individualIconsSettings(settingsGroup);
      this.dotsCountersSettings(settingsGroup);
      this.middleButtonSettings(settingsGroup);

      const notificationsGroup = this.createNotificationsGroup();
      this.dynamicIconsNotifications(notificationsGroup);
      this.autohideIconsNotifications(notificationsGroup);
      this.badgeStyleNotifications(notificationsGroup);
      this.includesEventsNotifications(notificationsGroup);

      const animationsGroup = this.createAnimationsGroup();
      this.animateIconAnimations(animationsGroup);
      this.iconBlinkingAnimations(animationsGroup);
      this.blinkIntervalAnimations(animationsGroup);

      this.add(settingsGroup);
      this.add(notificationsGroup);
      this.add(animationsGroup);
    }

    createSettingsGroup() {
      return this._utils.createPreferencesGroup({
        title: _("Indicator Settings"),
        description: _("Customize the indicator on the top panel."),
      });
    }

    createNotificationsGroup() {
      return this._utils.createPreferencesGroup({
        title: _("Indicator Notifications"),
        description: _("Customize the indicator when a new notification arrives."),
      });
    }

    createAnimationsGroup() {
      return this._utils.createPreferencesGroup({
        title: _("Indicator Animations"),
        description: _("Configure the indicator's animation when a new notification arrives."),
      });
    }

    _triggerEvent(switchRow, data) {
      switchRow.connect("notify::active", () => {
        this._settings.set_boolean(data.name, switchRow.active);
        reloadExtension();
      });
    }

    indicatorPositionSettings(group) {
      const keyData = getKeyMetadata(this._settings, "indicator-pos");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
        type: keyData.type,
        items: ["left", "center", "right"],
        model: [_("Left"), _("Center"), _("Right")],
      };

      const comboRow = this._utils.createComboRow(data);
      comboRow.connect("notify::selected", () => {
        this._settings.set_string(data.name, data.items[comboRow.selected]);
        reloadExtension();
      });

      group.add(comboRow);
    }

    indicatorIndexSettings(group) {
      const keyData = getKeyMetadata(this._settings, "indicator-index");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
      };

      const values = {
        lower: 0,
        upper: 20,
        step_increment: 1,
        page_increment: 2,
        value: keyData.currentValue,
      };

      const spinRow = this._utils.createSpinRow(data, values);
      spinRow.connect("notify::value", () => {
        this._settings.set_int(data.name, spinRow.value);
        reloadExtension();
      });

      group.add(spinRow);
    }

    individualIconsSettings(group) {
      const keyData = getKeyMetadata(this._settings, "individual-icons");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
      };

      const switchRow = this._utils.createSwitchRow(data);
      this._triggerEvent(switchRow, data);

      group.add(switchRow);
    }

    dotsCountersSettings(group) {
      const keyData = getKeyMetadata(this._settings, "show-label");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
      };

      const switchRow = this._utils.createSwitchRow(data);
      this._triggerEvent(switchRow, data);

      group.add(switchRow);
    }

    middleButtonSettings(group) {
      const keyData = getKeyMetadata(this._settings, "middle-click-dnd");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
      };

      const switchRow = this._utils.createSwitchRow(data);
      this._triggerEvent(switchRow, data);

      group.add(switchRow);
    }

    dynamicIconsNotifications(group) {
      const keyData = getKeyMetadata(this._settings, "change-icons");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
      };

      const switchRow = this._utils.createSwitchRow(data);
      this._triggerEvent(switchRow, data);

      group.add(switchRow);
    }

    autohideIconsNotifications(group) {
      const keyData = getKeyMetadata(this._settings, "autohide");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
        type: keyData.type,
        items: ["0", "1", "2"],
        model: [_("No"), _("Yes"), _("If Do Not Disturb is Off")],
      };

      const comboRow = this._utils.createComboRow(data);
      comboRow.connect("notify::selected", () => {
        this._settings.set_int(data.name, comboRow.selected);
        reloadExtension();
      });

      group.add(comboRow);
    }

    badgeStyleNotifications(group) {
      const keyData = getKeyMetadata(this._settings, "new-notification");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
        type: keyData.type,
        items: ["none", "dot", "count"],
        model: [_("Show Nothing"), _("Show Dot"), _("Show Count")],
      };

      const comboRow = this._utils.createComboRow(data);
      comboRow.connect("notify::selected", () => {
        this._settings.set_string(data.name, data.items[comboRow.selected]);
        reloadExtension();
      });

      group.add(comboRow);
    }

    includesEventsNotifications(group) {
      const keyData = getKeyMetadata(this._settings, "include-events-count");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
      };

      const switchRow = this._utils.createSwitchRow(data);
      this._triggerEvent(switchRow, data);
      group.add(switchRow);
    }

    animateIconAnimations(group) {
      const keyData = getKeyMetadata(this._settings, "animate-icon");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
      };

      const switchRow = this._utils.createSwitchRow(data);
      this._triggerEvent(switchRow, data);

      group.add(switchRow);
    }

    iconBlinkingAnimations(group) {
      const keyData = getKeyMetadata(this._settings, "blink-icon");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
      };

      const values = {
        lower: 0,
        upper: 100,
        step_increment: 1,
        page_increment: 10,
        value: keyData.currentValue,
      };

      const spinRow = this._utils.createSpinRow(data, values);
      spinRow.connect("notify::value", () => {
        this._settings.set_int(data.name, spinRow.value);
      });

      group.add(spinRow);
    }

    blinkIntervalAnimations(group) {
      const keyData = getKeyMetadata(this._settings, "blink-time");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
      };

      const values = {
        lower: 100,
        upper: 10000,
        step_increment: 10,
        page_increment: 100,
        value: keyData.currentValue,
      };

      const spinRow = this._utils.createSpinRow(data, values);
      spinRow.connect("notify::value", () => {
        this._settings.set_int(data.name, spinRow.value);
        reloadExtension();
      });

      group.add(spinRow);
    }
  },
);

const PrefsForNotifications = GObject.registerClass(
  class PrefsForNotifications extends Adw.PreferencesPage {
    constructor(utils, settings) {
      super();

      this._utils = utils;
      this._settings = settings;

      this._displayPrefs();
    }

    _displayPrefs() {
      const sectionsGroup = this._createSectionGroup();
      this.showMediaSection(sectionsGroup);
      this.showNotifSection(sectionsGroup);
      this.showEventsSection(sectionsGroup);

      const settingsGroup = this._createSettingsPanelGroup();
      this.showDndPositionOption(settingsGroup);
      this.showClearButtomOption(settingsGroup);
      this.showAutoCloseOption(settingsGroup);
      this.showMaxHeightOption(settingsGroup);
      this.applyMainMenuTransparency(settingsGroup);

      const shortcutsGroup = this._createShortcutGroup();
      this.showTogglePanelHotkey(shortcutsGroup);
      this.showClearNotifsHotkey(shortcutsGroup);
      this.showToggleDndHotkey(shortcutsGroup);

      this.add(settingsGroup);
      this.add(sectionsGroup);
      this.add(shortcutsGroup);
    }

    _createSectionGroup() {
      return this._utils.createPreferencesGroup({
        title: _("Section order"),
        description: _("Customize the order of the multimedia, events, and notifications sections."),
      });
    }

    _triggerEvent(comboRow, data) {
      comboRow.connect("notify::selected", (option) => {
        this._settings.set_int(data.name, option.selected);
        this._adjustOtherSectionsKeepingThisKeyValueSame(data.name);
        this._reorderOrderOfSections();
        reloadExtension();
      });

      this._settings.connect(`changed::${data.name}`, () => {
        comboRow.set_selected(this._settings.get_int(data.name));
      });
    }

    showMediaSection(group) {
      const keyData = getKeyMetadata(this._settings, "show-media");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
        type: keyData.type,
        items: ["none", "top", "middle", "bottom"],
        model: [_("Don't Show"), _("At The Top"), _("In The Middle"), _("At The Bottom")],
      };

      const comboRow = this._utils.createComboRow(data);
      this._triggerEvent(comboRow, keyData);

      group.add(comboRow);
    }

    showNotifSection(group) {
      const keyData = getKeyMetadata(this._settings, "show-notification");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
        type: keyData.type,
        items: ["none", "top", "middle", "bottom"],
        model: [_("Don't Show"), _("At The Top"), _("In The Middle"), _("At The Bottom")],
      };

      const comboRow = this._utils.createComboRow(data);
      this._triggerEvent(comboRow, keyData);

      group.add(comboRow);
    }

    showEventsSection(group) {
      const keyData = getKeyMetadata(this._settings, "show-events");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
        type: keyData.type,
        items: ["none", "top", "middle", "bottom"],
        model: [_("Don't Show"), _("At The Top"), _("In The Middle"), _("At The Bottom")],
      };

      const comboRow = this._utils.createComboRow(data);
      this._triggerEvent(comboRow, keyData);

      group.add(comboRow);
    }

    _createSettingsPanelGroup() {
      return this._utils.createPreferencesGroup({
        title: _("Main panel settings"),
        description: _("Customize the main panel."),
      });
    }

    showDndPositionOption(group) {
      const keyData = getKeyMetadata(this._settings, "dnd-position");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
        type: keyData.type,
        items: ["none", "top", "bottom"],
        model: [_("Don't Show"), _("On Top"), _("At Bottom")],
      };

      const comboRow = this._utils.createComboRow(data);
      comboRow.connect("notify::selected", () => {
        this._settings.set_string(data.name, data.items[comboRow.selected]);
        reloadExtension();
      });

      group.add(comboRow);
    }

    showClearButtomOption(group) {
      const keyData = getKeyMetadata(this._settings, "clear-button-alignment");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
        type: keyData.type,
        items: ["left", "center", "right", "hide"],
        model: [_("Left"), _("Center"), _("Right"), _("Don't Show")],
      };

      const comboRow = this._utils.createComboRow(data);
      comboRow.connect("notify::selected", () => {
        this._settings.set_string(data.name, data.items[comboRow.selected]);
        reloadExtension();
      });

      group.add(comboRow);
    }

    showAutoCloseOption(group) {
      const keyData = getKeyMetadata(this._settings, "autoclose-menu");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
      };

      const switchRow = this._utils.createSwitchRow(data);
      switchRow.connect("notify::active", () => {
        this._settings.set_boolean(data.name, switchRow.active);
        reloadExtension();
      });

      group.add(switchRow);
    }

    showMaxHeightOption(group) {
      const keyData = getKeyMetadata(this._settings, "max-height");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
      };

      const values = {
        lower: 20,
        upper: 100,
        step_increment: 5,
        page_increment: 20,
        value: keyData.currentValue,
      };

      const spinRow = this._utils.createSpinRow(data, values);

      spinRow.connect("notify::value", () => {
        this._settings.set_int(data.name, spinRow.value);
        reloadExtension();
      });

      group.add(spinRow);
    }

    applyMainMenuTransparency(group) {
      const keyData = getKeyMetadata(this._settings, "main-menu-transparency");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
      };

      const transparencySwitch = this._utils.createSwitchRow(data);

      transparencySwitch.connect("notify::active", () => {
        this._settings.set_boolean(data.name, transparencySwitch.active);
        reloadExtension();
      });

      group.add(transparencySwitch);
    }

    _createShortcutGroup() {
      return this._utils.createPreferencesGroup({
        title: _("Notification Center Hotkeys"),
        description: _("Customize the hotkeys in the Notification Center."),
      });
    }

    showTogglePanelHotkey(group) {
      const keyData = getKeyMetadata(this._settings, "indicator-shortcut");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
        type: keyData.type,
        items: ["<Alt>", "<Ctrl>", "<Shift>", "<Super>"],
        model: [_("Alt Key"), _("Ctrl Key"), _("Shift Key"), _("Super Key")],
      };

      group.add(this._utils.createShortcutRow(data));
    }

    showClearNotifsHotkey(group) {
      const keyData = getKeyMetadata(this._settings, "notifs-clear-shortcut");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
        type: keyData.type,
        items: ["<Alt>", "<Ctrl>", "<Shift>", "<Super>"],
        model: [_("Alt Key"), _("Ctrl Key"), _("Shift Key"), _("Super Key")],
      };

      group.add(this._utils.createShortcutRow(data));
    }

    showToggleDndHotkey(group) {
      const keyData = getKeyMetadata(this._settings, "dnd-toggle-shortcut");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
        type: keyData.type,
        items: ["<Alt>", "<Ctrl>", "<Shift>", "<Super>"],
        model: [_("Alt Key"), _("Ctrl Key"), _("Shift Key"), _("Super Key")],
      };

      group.add(this._utils.createShortcutRow(data));
    }

    _adjustOtherSectionsKeepingThisKeyValueSame(KEY) {
      const currentKeyValue = this._settings.get_int(KEY);
      const currentSection = KEY.substring(5, KEY.length);

      if (currentKeyValue == 0) {
        return;
      }

      const mediaNotificationEventsSectionOrder = [
        this._settings.get_int("show-media"),
        this._settings.get_int("show-notification"),
        this._settings.get_int("show-events"),
      ];

      let missingValue = 1;

      for (missingValue = 1; missingValue <= 3; missingValue++) {
        if (mediaNotificationEventsSectionOrder.indexOf(missingValue) == -1) {
          break;
        }
      }

      if (currentKeyValue == mediaNotificationEventsSectionOrder[0] && currentSection != "media") {
        this._settings.set_int("show-media", missingValue);
      }

      if (currentKeyValue == mediaNotificationEventsSectionOrder[1] && currentSection != "notification") {
        this._settings.set_int("show-notification", missingValue);
      }

      if (currentKeyValue == mediaNotificationEventsSectionOrder[2] && currentSection != "events") {
        this._settings.set_int("show-events", missingValue);
      }
    }

    _reorderOrderOfSections() {
      const orderStr = ["noValue", "noValue", "noValue"];

      const mediaNotificationEventsSectionOrder = [
        this._settings.get_int("show-media"),
        this._settings.get_int("show-notification"),
        this._settings.get_int("show-events"),
      ];

      if (mediaNotificationEventsSectionOrder[0] != 0) {
        orderStr[mediaNotificationEventsSectionOrder[0] - 1] = "media";
      }

      if (mediaNotificationEventsSectionOrder[1] != 0) {
        orderStr[mediaNotificationEventsSectionOrder[1] - 1] = "notification";
      }

      if (mediaNotificationEventsSectionOrder[2] != 0) {
        orderStr[mediaNotificationEventsSectionOrder[2] - 1] = "events";
      }

      const tempOrderStr = [];

      for (let i = 0; i < 3; i++) {
        if (orderStr[i] != "noValue") {
          tempOrderStr.push(orderStr[i]);
        }
      }

      this._settings.set_strv("sections-order", tempOrderStr);
    }
  },
);

const PrefsForBanner = GObject.registerClass(
  class PrefsForBanner extends Adw.PreferencesPage {
    constructor(utils, settings) {
      super();

      this._utils = utils;
      this._settings = settings;

      this._displayPrefs();
    }

    _displayPrefs() {
      const settingsGroup = this.createSettingsGroup();
      this.bannerPosition(settingsGroup);
      this.bannerTransparency(settingsGroup);
      this.bannerTransparencyLevel(settingsGroup);

      const animationGroup = this.createAnimationsGroup();
      this.bannerAnimation(animationGroup);
      this.bannerExitAnimation(animationGroup);

      const optionsGroup = this.createOptionsGroup();
      this.bannerDirection(optionsGroup);
      this.bannerDuration(optionsGroup);
      this.bannerCurve(optionsGroup);

      const previewGroup = this.createPreviewGroup();
      this.bannerPreview(previewGroup);

      this.add(settingsGroup);
      this.add(animationGroup);
      this.add(optionsGroup);
      this.add(previewGroup);
    }

    createSettingsGroup() {
      return this._utils.createPreferencesGroup({
        title: _("Banner Settings"),
        description: _("Customize the notification banners."),
      });
    }

    createAnimationsGroup() {
      return this._utils.createPreferencesGroup({
        title: _("Animation"),
        description: _("Enable or disable the animations for notification banners."),
      });
    }

    createOptionsGroup() {
      return this._utils.createPreferencesGroup({
        title: _("Animation Options"),
        description: _("Customize the direction, duration, and animation curve."),
      });
    }

    createPreviewGroup() {
      return this._utils.createPreferencesGroup({
        title: _("Preview Notification"),
        description: _("Display a temporary notification preview."),
      });
    }

    bannerPosition(group) {
      const keyData = getKeyMetadata(this._settings, "banner-pos");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
        type: keyData.type,
        items: ["11", "12", "13", "21", "22", "23", "31", "32", "33"],
        model: [
          _("Top Left"),
          _("Top Center"),
          _("Top Right"),
          _("Middle Left"),
          _("Middle Center"),
          _("Middle Right"),
          _("Bottom Left"),
          _("Bottom Center"),
          _("Bottom Right"),
        ],
      };

      const positionRow = this._utils.createComboRow(data);
      positionRow.connect("notify::selected", () => {
        this._settings.set_string(data.name, data.items[positionRow.selected]);
        reloadExtension();
      });

      group.add(positionRow);
    }

    bannerTransparency(group) {
      const keyData = getKeyMetadata(this._settings, "banner-transparency");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
      };

      const transparencySwitch = this._utils.createSwitchRow(data);

      transparencySwitch.connect("notify::active", () =>
        this._settings.set_boolean(data.name, transparencySwitch.active),
      );

      group.add(transparencySwitch);
    }

    bannerTransparencyLevel(group) {
      const keyData = getKeyMetadata(this._settings, "banner-transparency-level");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
        switch: false,
        expanded: false,
      };

      const values = {
        lower: 0,
        upper: 100,
        step_increment: 1,
        page_increment: 10,
        value: keyData.currentValue,
      };

      const scaleRow = this._utils.createScaleRow(data, values);

      group.add(scaleRow);
    }

    bannerAnimation(group) {
      const keyData = getKeyMetadata(this._settings, "banner-animation");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
      };

      const animationSwitch = this._utils.createSwitchRow(data);
      animationSwitch.connect("notify::active", () => {
        this._settings.set_boolean(data.name, animationSwitch.active);
      });

      group.add(animationSwitch);
    }

    bannerExitAnimation(group) {
      const keyData = getKeyMetadata(this._settings, "banner-exit-animation");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
      };

      const animationSwitch = this._utils.createSwitchRow(data);

      animationSwitch.connect("notify::active", () => {
        this._settings.set_boolean(data.name, animationSwitch.active);
      });

      group.add(animationSwitch);
    }

    bannerDirection(group) {
      const keyData = getKeyMetadata(this._settings, "banner-direction");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
        type: keyData.type,
        items: ["left", "top", "right", "bottom"],
        model: [_("On the left"), _("From the top"), _("On the right"), _("From the bottom")],
      };

      const directionRow = this._utils.createComboRow(data);
      directionRow.connect("notify::selected", () =>
        this._settings.set_string(data.name, data.items[directionRow.selected]),
      );

      group.add(directionRow);
    }

    bannerDuration(group) {
      const keyData = getKeyMetadata(this._settings, "banner-duration");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
      };

      const values = {
        lower: 150,
        upper: 1500,
        step_increment: 50,
        page_increment: 100,
        value: keyData.currentValue,
      };

      const durationRow = this._utils.createSpinRow(data, values);
      durationRow.connect("notify::value", () => {
        this._settings.set_int(data.name, durationRow.value);
      });

      group.add(durationRow);
    }

    bannerCurve(group) {
      const keyData = getKeyMetadata(this._settings, "banner-curve");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
        type: keyData.type,
        items: ["ease-out-quad", "ease-out-cubic", "ease-out-back", "ease-out-elastic", "ease-out-bounce"],
        model: [_("Smooth"), _("Smooth Plus"), _("Overshoot"), _("Elastic"), _("Bounce")],
      };

      const curveRow = this._utils.createComboRow(data);
      curveRow.connect("notify::selected", () => {
        this._settings.set_string(data.name, data.items[curveRow.selected]);
      });

      group.add(curveRow);
    }

    bannerPreview(group) {
      const keyData = getKeyMetadata(this._settings, "preview-notification-signal");
      const data = {
        title: _(keyData.summary),
        subtitle: _(keyData.description),
        name: keyData.name,
        label: _("Show"),
      };

      const { actionRow, widget } = this._utils.createActionRowWithButton(data);

      widget.connect("clicked", () => {
        this._settings.set_int(data.name, this._settings.get_int(data.name) + 1);
      });

      group.add(actionRow);
    }
  },
);

export default class Prefs extends ExtensionPreferences {
  fillPreferencesWindow(window) {
    this.initTranslations();
    this._extensionPath = this.path;

    this._settings = this.getSettings();
    gSettings = this.getSettings();

    const toolbarView = this._createToolbarView();

    window.set_default_size(-1, 860);
    window.set_content(toolbarView);
  }

  _createToolbarView() {
    const viewStack = this._createViewStack();

    const viewSwitcher = new Adw.ViewSwitcher({
      stack: viewStack,
      policy: Adw.ViewSwitcherPolicy.WIDE,
    });

    const headerBar = new Adw.HeaderBar({
      titleWidget: viewSwitcher,
    });

    const toolbarView = new Adw.ToolbarView();
    toolbarView.add_top_bar(headerBar);
    toolbarView.set_content(viewStack);

    return toolbarView;
  }

  _createViewStack() {
    const utils = new Utils(this._settings);
    const viewStack = new Adw.ViewStack();
    const listChilds = [
      {
        child: new PrefsForNotifications(utils, this._settings),
        name: "main-panel",
        title: _("Panel"),
        icon: "view-dual-symbolic",
      },
      {
        child: new PrefsForBanner(utils, this._settings),
        name: "banner",
        title: _("Banner"),
        icon: "preferences-desktop-display-symbolic",
      },
      {
        child: new PrefsForCalendar(utils, this._settings),
        name: "calendar",
        title: _("Calendar"),
        icon: "x-office-calendar-symbolic",
      },
      {
        child: new PrefsForIndicator(utils, this._settings),
        name: "indicator",
        title: _("Indicator"),
        icon: "preferences-system-notifications-symbolic",
      },
      {
        child: new PrefsForAppList(utils, this._settings),
        name: "profiles",
        title: _("Profiles"),
        icon: "view-list-symbolic",
      },
      {
        child: new PrefsForAbout(utils, this.path, this.metadata, this._settings),
        name: "about",
        title: _("About"),
        icon: "help-about-symbolic",
      },
    ];

    for (const item of listChilds) {
      viewStack.add_titled(item.child, item.name, item.title);
      viewStack.get_page(item.child).set_icon_name(item.icon);
    }
    return viewStack;
  }
}
