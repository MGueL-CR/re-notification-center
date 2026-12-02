import Gtk from "gi://Gtk";
import Adw from "gi://Adw";

export class Utils {
  constructor(settings) {
    this._settings = settings;
  }

  createBlankPreferencesGroup() {
    return new Adw.PreferencesGroup();
  }

  createPreferencesGroup(values) {
    return new Adw.PreferencesGroup({
      title: values.title,
      description: values.description,
    });
  }

  createGroupWithSuffix(group, button) {
    button.set_halign(Gtk.Align.FILL);
    button.set_valign(Gtk.Align.END);
    group.set_header_suffix(button);
  }

  createEntryRow(data) {
    return new Adw.EntryRow(data);
  }

  _selectedItem(data) {
    let value;

    switch (data.type) {
      case "i":
      case true:
        value = this._settings.get_int(data.name);
        break;
      case "s":
      case false:
        value = data.items.indexOf(this._settings.get_string(data.name));
        break;
      default:
        const keyVal = this._settings.get_strv(data.name);
        value = data.items.indexOf(keyVal.at(0).slice(0, -1));
        break;
    }
    return value;
  }

  createComboRow(data) {
    const modelList = Gtk.StringList.new(data.model);

    return new Adw.ComboRow({
      title: data.title,
      subtitle: data.subtitle,
      model: modelList,
      selected: this._selectedItem(data),
    });
  }

  createSwitchRow(data) {
    const switchRow = new Adw.SwitchRow({
      title: data.title,
      subtitle: data.subtitle,
      active: this._settings.get_boolean(data.name),
    });

    return switchRow;
  }

  createSpinRow(data, params) {
    const adjustments = new Gtk.Adjustment(params);

    const spinRow = new Adw.SpinRow({
      title: data.title,
      subtitle: data.subtitle,
      adjustment: adjustments,
      digits: 0,
    });

    return spinRow;
  }

  createScaleRow(data, params) {
    const scaleRow = this.createExpanderRow(data);

    const adjustment = new Gtk.Adjustment(params);

    const scale = new Gtk.Scale({
      orientation: Gtk.Orientation.HORIZONTAL,
      adjustment,
      digits: 0,
      draw_value: true,
      hexpand: true,
      vexpand: true,
      width_request: 500,
      valign: Gtk.Align.CENTER,
      halign: Gtk.Align.CENTER,
    });

    scale.connect("value-changed", () => {
      this._settings.set_int(data.name, Math.round(scale.get_value()));
    });

    for (let i = 10; i < 100; i += 10) {
      if (i !== 50) {
        scale.add_mark(i, Gtk.PositionType.BOTTOM, null);
      } else {
        scale.add_mark(i, Gtk.PositionType.BOTTOM, "50");
      }
    }

    [
      { index: 0, label: "Min" },
      { index: 15, label: "15" },
      { index: 25, label: "25" },
      { index: 75, label: "75" },
      { index: 100, label: "Max" },
    ].forEach((mark) => {
      scale.add_mark(mark.index, Gtk.PositionType.BOTTOM, mark.label);
    });

    scaleRow.add_row(scale);

    return scaleRow;
  }

  createButtonWithContent(lblLabel) {
    const content = new Adw.ButtonContent({
      icon_name: "document-open-symbolic",
      label: lblLabel,
      use_underline: true,
    });

    const buttonContent = new Gtk.Button();
    buttonContent.get_style_context().add_class("flat");
    buttonContent.set_child(content);
    return buttonContent;
  }

  createPreferencesRow(widgets) {
    const prefsRow = new Adw.PreferencesRow();

    const box = new Gtk.Box({
      orientation: Gtk.Orientation.VERTICAL,
      spacing: 12,
      margin_top: 12,
      margin_bottom: 12,
      margin_start: 12,
      margin_end: 12,
    });

    const iconImageBox = new Gtk.Box({ halign: Gtk.Align.CENTER });
    iconImageBox.append(widgets.appIcon);

    box.append(iconImageBox);
    box.append(widgets.appLabel);

    if (widgets.appVersion) {
      box.append(widgets.appVersion);
    }

    if (widgets.appDescription) {
      box.append(widgets.appDescription);
    }

    prefsRow.set_child(box);

    return prefsRow;
  }

  createActionRowWithButton(data) {
    const actionRow = new Adw.ActionRow({
      title: data.title,
      subtitle: data.subtitle,
    });

    const widget = new Gtk.Button({
      label: data.label,
      valign: Gtk.Align.CENTER,
    });

    actionRow.add_suffix(widget);
    actionRow.activatable_widget = widget;

    return { actionRow, widget };
  }

  createActionRowWithPrefixAndSuffix(data) {
    const actionRow = new Adw.ActionRow();

    const buttonPrefix = new Gtk.Button({
      label: data.lblPrefix,
      valign: Gtk.Align.CENTER,
      width_request: 100,
    });

    const buttonSuffix = new Gtk.Button({
      label: data.lblSuffix,
      valign: Gtk.Align.CENTER,
      width_request: 100,
    });

    actionRow.add_prefix(buttonPrefix);
    actionRow.add_suffix(buttonSuffix);

    return { row: actionRow, btnLeft: buttonPrefix, btnRight: buttonSuffix };
  }

  createShortcutRow(data) {
    const keyVal = this._settings.get_strv(data.name);

    const charEntry = new Gtk.Entry({
      placeholder_text: "K",
      text: keyVal.at(0).at(-1).toUpperCase(),
      xalign: 0.5,
      max_length: 1,
      max_width_chars: 2,
      valign: Gtk.Align.CENTER,
    });

    const shortcutRow = this.createComboRow(data);
    shortcutRow.connect("notify::selected", () => {
      saveKeyVal();
    });
    charEntry.connect("changed", () => {
      saveKeyVal();
    });

    const saveKeyVal = () => {
      keyVal.pop();
      keyVal.push(data.items[shortcutRow.selected] + charEntry.text.toLowerCase());
      this._settings.set_strv(data.name, keyVal);
    };

    shortcutRow.add_suffix(
      new Gtk.Label({
        label: "+",
        valign: Gtk.Align.CENTER,
        css_classes: ["dim-label"],
      }),
    );
    shortcutRow.add_suffix(charEntry);

    return shortcutRow;
  }

  createExpanderRow(data) {
    return new Adw.ExpanderRow({
      title: data.title,
      subtitle: data.subtitle,
      show_enable_switch: data.switch,
      expanded: data.expanded,
    });
  }

  createLinkRow(data) {
    const linkRow = new Adw.ActionRow({
      title: data.title,
      subtitle: data.subtitle,
      icon_name: data.icon,
      activatable: data.active,
    });

    linkRow.add_suffix(
      new Gtk.Image({
        icon_name: "adw-external-link-symbolic",
      }),
    );

    linkRow.connect("activated", (row) => {
      const parentWindow = row.get_root();
      const launcher = new Gtk.UriLauncher({
        uri: data.link,
      });

      launcher.launch(parentWindow, null, null);
    });

    return linkRow;
  }
}
