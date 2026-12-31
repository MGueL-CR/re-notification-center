import Meta from "gi://Meta";
import Shell from "gi://Shell";
import Clutter from "gi://Clutter";
import St from "gi://St";
import Gio from "gi://Gio";
import GObject from "gi://GObject";

import * as Main from "resource:///org/gnome/shell/ui/main.js";
import * as MessageTray from "resource:///org/gnome/shell/ui/messageTray.js";
import * as PanelMenu from "resource:///org/gnome/shell/ui/panelMenu.js";
import * as PopupMenu from "resource:///org/gnome/shell/ui/popupMenu.js";
import * as Util from "resource:///org/gnome/shell/misc/util.js";
import { Extension, gettext as _ } from "resource:///org/gnome/shell/extensions/extension.js";

import {
  ANIMATES,
  EVENTS_POSITION,
  DND_POSITION,
  CLEAR_BUTTON_ALIGNMENT,
  NEW_NOTIFICATION,
  BLACKLIST_ACTION,
  AUTOHIDE,
  EVENTS_ACTION,
} from "./extensionConstants.js";

export default class ReNotificationCenter extends Extension {
  enable() {
    this.prefs = this.getSettings();
    this._enableNotificationCenter();
  }

  disable() {
    this._disableNotificationCenter();
    this.prefs = null;
  }

  _enableNotificationCenter() {
    this.notificationCenter = new NotificationCenter(this.prefs, () => this.openPreferences());
    this.notificationCenter.startNotificationCenter();

    this.prefs.connectObject(
      "changed::reload-profiles-signal",
      () => this.notificationCenter.loadPreferences(),
      "changed::reload-signal",
      () => this._reloadNotificationCenter(),
      "changed::preview-notification-signal",
      () => this.notificationCenter.showPreviewNotification(),
      this,
    );
  }

  _disableNotificationCenter() {
    this.prefs.disconnectObject(this);

    if (this.notificationCenter) {
      this.notificationCenter.undoChanges();
      this.notificationCenter.destroy();
      this.notificationCenter = null;
    }
  }

  _reloadNotificationCenter() {
    this._disableNotificationCenter();
    this._enableNotificationCenter();
  }
}

const NotificationCenter = GObject.registerClass(
  class NotificationCenter extends PanelMenu.Button {
    constructor(prefs, openPreferences) {
      super(1 - 0.5 * prefs.get_enum("indicator-pos"), "NotificationCenter", false);

      this.prefs = prefs;
      this.openPreferences = openPreferences;
      this._messageList = Main.panel.statusArea.dateMenu._messageList;
      this._messageListParent = this._messageList.get_parent();
      this.mediaSection = this._messageList._mediaSection;
      this.notificationSection = this._messageList._notificationSection;
      this.eventsSection = Main.panel.statusArea.dateMenu._eventsItem;
      this.newEventsSectionParent = this.eventsSection.get_parent();
      this.originalEventsSectionParent = this.newEventsSectionParent;
      this.dateMenuVbox = this._messageListParent.get_children()[1];

      this.messageTray = Main.messageTray;
      this.originalShowNotification = this.messageTray._showNotification;
      this.originalUpdateShowingNotification = this.messageTray._updateShowingNotification;
      this.originalHideNotification = this.messageTray._hideNotification;

      this.originalShowNotificationDescriptor = Object.getOwnPropertyDescriptor(this.messageTray, "_showNotification");
      this.originalUpdateShowingNotificationDescriptor = Object.getOwnPropertyDescriptor(
        this.messageTray,
        "_updateShowingNotification",
      );
      this.originalHideNotificationDescriptor = Object.getOwnPropertyDescriptor(this.messageTray, "_hideNotification");

      this.isNewBanner = false;
      this.showNotificationWrapper = null;
      this.updateShowingNotificationWrapper = null;
      this.hideNotificationWrapper = null;

      this.bannerTransparency = false;
      this.bannerTransparencyLevel = 50;
      this.bannerTransparencyStates = new Map();

      this.loadPreferences();

      this.iconTheme = new St.IconTheme();
      this.textureCache = St.TextureCache.get_default();
      this.notificationIconName = null;

      this._previewNotificationSource = null;
      this.notificationCount = 0;
      this.eventsCount = 0;
      this.mediaCount = 0;
      this.seenEvents = false;
      this.isDndOff = true;
      this.dndpref = Main.panel.statusArea.dateMenu._indicator._settings;

      this.eventsIcon = new St.Icon({
        style_class: "system-status-icon",
        icon_name: "x-office-calendar-symbolic",
        visible: true,
      });
      this.mediaIcon = new St.Icon({
        style_class: "system-status-icon",
        icon_name: "audio-x-generic-symbolic",
        visible: false,
      });
      this.notificationIcon = new St.Icon({
        style_class: "system-status-icon",
        icon_name: "preferences-system-notifications-symbolic",
        visible: true,
      });

      this.eventsLabel = new St.Label({
        style_class: "notification-center-panel-badge",
        x_align: Clutter.ActorAlign.END,
        y_align: Clutter.ActorAlign.START,
        x_expand: true,
        y_expand: true,
        visible: false,
      });
      this.notificationLabel = new St.Label({
        style_class: "notification-center-panel-badge",
        x_align: Clutter.ActorAlign.END,
        y_align: Clutter.ActorAlign.START,
        x_expand: true,
        y_expand: true,
        visible: false,
      });

      this.notificationBin = new St.Widget({
        layout_manager: new Clutter.BinLayout(),
        name: "notification-bin",
        x_expand: true,
        y_expand: true,
      });
      this.eventsBin = new St.Widget({
        layout_manager: new Clutter.BinLayout(),
        name: "event-bin",
        x_expand: true,
        y_expand: true,
      });

      this._indicator = new St.BoxLayout({
        style_class: "panel-status-menu-box",
      });
      this.box = new St.BoxLayout({
        style_class: "notification-center-message-list",
        vertical: true,
      });
      this.clearButton = new St.Button({
        style_class: "notification-center-clear-button button",
        label: _("Clear"),
        can_focus: true,
        visible: false,
      });
      this.dndItem = new PopupMenu.PopupSwitchMenuItem(_("Do Not Disturb"), false, {
        can_focus: false,
      });

      this.contextMenu = new PopupMenu.PopupMenu(this, 0.5, St.Side.TOP);
      this.contextDndItem = new PopupMenu.PopupSwitchMenuItem(_("Do Not Disturb"), false);
      this.contextPreferencesItem = new PopupMenu.PopupMenuItem(_("Preferences"));
      this.contextClearItem = new PopupMenu.PopupMenuItem(_("Clear Notifications"));

      this.noNotificationLabel = new St.Label({
        text: _("No Notifications"),
        x_align: Clutter.ActorAlign.CENTER,
      });
      this.noNotificationsIcon = new St.Icon({
        icon_name: "no-notifications-symbolic",
      });
      this.noNotificationsPlaceholder = new St.BoxLayout({
        x_align: Clutter.ActorAlign.CENTER,
        y_align: Clutter.ActorAlign.CENTER,
        x_expand: true,
        y_expand: true,
        vertical: true,
      });

      const scaleFactor = St.ThemeContext.get_for_stage(global.stage).scale_factor;
      const minWidth = this._messageList.width / scaleFactor;
      const maxHeight = 0.01 * this.prefs.get_int("max-height") * Main.layoutManager.monitors[0].height;
      this.scrollView = new St.ScrollView({
        hscrollbar_policy: St.PolicyType.NEVER,
        style: `min-width: ${minWidth}px;
          max-height: ${maxHeight}px; 
          max-width: ${minWidth}px; 
          padding: 0px;`,
      });

      this.add_style_class_name("notification-center-panel-button");
      this.notificationIcon.set_pivot_point(0.5, 0);
    }

    animateOnNewNotification(times, op = ANIMATES.ICON_SWING_INITIAL_OPACITY, angle = ANIMATES.ICON_SWING_ANGLE) {
      [this.visible, this.notificationBin.visible] = [true, true];
      this.notificationLabel.opacity = 0;
      if (times == 0) {
        this.notificationLabel.opacity = 255;
        this.notificationIcon.ease({
          duration: this.swingTime,
          scale_x: 1.0,
          scale_y: 1.0,
          translation_y: 0,
          opacity: 255,
          rotation_angle_z: 0,
          onComplete: () => {
            if (this.animateBadge) this.blinkIcon(this.blinkCount, 0);
          },
        });
        return;
      }

      this.notificationIcon.ease({
        duration: this.swingTime,
        scale_x: ANIMATES.ICON_SWING_SCALE,
        scale_y: ANIMATES.ICON_SWING_SCALE,
        translation_y: ANIMATES.ICON_SWING_TRANSLATION_Y,
        opacity: op,
        rotation_angle_z: angle,
        onComplete: () => this.animateOnNewNotification(--times, op - 1, -angle),
      });
    }

    _applyTransparencyPanels() {
      if (this.CalendarMenuTransparency) {
        Main.panel.statusArea.dateMenu.menu.actor.add_style_class_name("notification-center-calendar");
      }

      if (this.MainMenuTransparency) {
        this.menu.actor.add_style_class_name("notification-center-main");
        this.contextMenu.actor.add_style_class_name("notification-center-context-menu");
      }
    }

    _applyBannerTransparency(banner) {
      if (!banner) return;

      if (!this.bannerTransparency) {
        this._restoreBannerTransparency(banner);
        return;
      }

      let state = this.bannerTransparencyStates.get(banner);

      if (!state) {
        const background = banner.get_theme_node().get_background_color();

        state = {
          originalStyle: banner.get_style(),
          hadStyleClass: banner.has_style_class_name("notification-center-banner"),
          red: background.red,
          green: background.green,
          blue: background.blue,
          hovered: false,
        };

        this.bannerTransparencyStates.set(banner, state);

        banner.add_style_class_name("notification-center-banner");

        banner.connectObject(
          "enter-event",
          () => {
            state.hovered = true;
            this._updateBannerTransparency(banner);

            return Clutter.EVENT_PROPAGATE;
          },
          "leave-event",
          () => {
            state.hovered = false;
            this._updateBannerTransparency(banner);

            return Clutter.EVENT_PROPAGATE;
          },
          "destroy",
          () => {
            this._forgetBannerTransparency(banner);
          },
          this,
        );
      }

      this._updateBannerTransparency(banner);
    }

    blinkIcon(blinkCount, opacity) {
      this.manageAutohide();
      if (blinkCount > 0) {
        this.notificationLabel.ease({
          duration: this.blinkTime,
          opacity: opacity,
          onComplete: () => this.blinkIcon(--blinkCount, opacity == 255 ? 100 : 255),
        });
      }
    }

    blinkIconStopIfBlinking() {
      this.notificationIcon.remove_all_transitions();
      this.notificationIcon.set_opacity(255);
    }

    _destroyPreviewNotification() {
      if (this._previewNotificationSource) {
        this._previewNotificationSource.destroy();
        this._previewNotificationSource = null;
      }
    }

    dndToggle() {
      this.dndpref.set_boolean("show-banners", !this.dndpref.get_boolean("show-banners"));
    }

    _forgetBannerTransparency(banner) {
      const state = this.bannerTransparencyStates.get(banner);

      if (!state) return;

      banner.disconnectObject(this);
      this.bannerTransparencyStates.delete(banner);
    }

    _getSignalLookup(action) {
      const getAction = action ? "added" : "removed";

      return GObject.signal_lookup(`child-${getAction}`, new St.BoxLayout())
        ? `child-${getAction}`
        : `actor-${getAction}`;
    }

    _installShowNotificationWrapper() {
      const notificationCenter = this;

      this.showNotificationWrapper = function (...args) {
        const previousState = notificationCenter.isNewBanner;
        notificationCenter.isNewBanner = true;

        try {
          const result = notificationCenter.originalShowNotification.apply(this, args);

          notificationCenter._applyBannerTransparency(this._banner);

          return result;
        } finally {
          notificationCenter.isNewBanner = previousState;
        }
      };

      this.messageTray._showNotification = this.showNotificationWrapper;
    }

    _installUpdateShowingNotificationWrapper() {
      const notificationCenter = this;

      this.updateShowingNotificationWrapper = function (...args) {
        const result = notificationCenter.originalUpdateShowingNotification.apply(this, args);

        const bannerBin = this._bannerBin;

        if (bannerBin) {
          bannerBin.translation_x = 0;
          bannerBin.translation_y = 0;
        }

        if (notificationCenter.isNewBanner && notificationCenter.bannerAnimation) {
          const banner = this._banner;

          if (banner && bannerBin) {
            banner.connectObject(
              "notify::allocation",
              (actor, pspec) => {
                actor.disconnectObject(actor);

                bannerBin.remove_transition("y");
                bannerBin.y = 0;

                const monitorIndex = global.display.get_primary_monitor();
                const workArea = Main.layoutManager.getWorkAreaForMonitor(monitorIndex);

                const [binX, binY] = bannerBin.get_transformed_position();
                const [binWidth, binHeight] = bannerBin.get_transformed_size();

                let property;
                let offset;

                switch (notificationCenter.bannerDirection) {
                  case "left":
                    property = "translation_x";
                    offset = workArea.x - binX;
                    break;
                  case "right":
                    property = "translation_x";
                    offset = workArea.x + workArea.width - binWidth - binX;
                    break;
                  case "top":
                    property = "translation_y";
                    offset = workArea.y - binY;
                    break;
                  case "bottom":
                    property = "translation_y";
                    offset = workArea.y + workArea.height - binHeight - binY;
                    break;
                }

                if (!property) return;

                bannerBin[property] = offset;

                const curveModes = {
                  "ease-out-quad": Clutter.AnimationMode.EASE_OUT_QUAD,
                  "ease-out-cubic": Clutter.AnimationMode.EASE_OUT_CUBIC,
                  "ease-out-back": Clutter.AnimationMode.EASE_OUT_BACK,
                  "ease-out-elastic": Clutter.AnimationMode.EASE_OUT_ELASTIC,
                  "ease-out-bounce": Clutter.AnimationMode.EASE_OUT_BOUNCE,
                };

                bannerBin.ease({
                  [property]: 0,
                  duration: notificationCenter.bannerDuration,
                  mode: curveModes[notificationCenter.bannerCurve] ?? Clutter.AnimationMode.EASE_OUT_QUAD,
                });
              },
              banner,
            );
          }
        }
        return result;
      };

      this.messageTray._updateShowingNotification = this.updateShowingNotificationWrapper;
    }

    _installHideNotificationWrapper() {
      const notificationCenter = this;

      this.hideNotificationWrapper = function (...args) {
        const animate = args[0];
        const bannerBin = this._bannerBin;

        if (!animate || !notificationCenter.bannerExitAnimation || !bannerBin) {
          return notificationCenter.originalHideNotification.apply(this, args);
        }

        const monitorIndex = global.display.get_primary_monitor();
        const workArea = Main.layoutManager.getWorkAreaForMonitor(monitorIndex);

        const [binX, binY] = bannerBin.get_transformed_position();
        const [binWidth, binHeight] = bannerBin.get_transformed_size();

        let property;
        let offset;

        switch (notificationCenter.bannerDirection) {
          case "left":
            property = "translation_x";
            offset = workArea.x - binX;
            break;
          case "right":
            property = "translation_x";
            offset = workArea.x + workArea.width - binWidth - binX;
            break;
          case "top":
            property = "translation_y";
            offset = workArea.y - binY;
            break;
          case "bottom":
            property = "translation_y";
            offset = workArea.y + workArea.height - binHeight - binY;
            break;
        }

        if (!property || !Number.isFinite(offset)) {
          return notificationCenter.originalHideNotification.apply(this, args);
        }

        const result = notificationCenter.originalHideNotification.apply(this, args);

        bannerBin.remove_transition("y");
        bannerBin.remove_transition("opacity");

        const exitDuration = ANIMATES.BANNER_EXIT_DURATION_MS;

        bannerBin.ease({
          [property]: offset,
          duration: exitDuration,
          mode: Clutter.AnimationMode.EASE_IN_CUBIC,
          onComplete: () => {
            this._notificationState = MessageTray.State.HIDDEN;
            this._hideNotificationCompleted();
            this._updateState();
          },
        });

        bannerBin.ease({
          opacity: 0,
          duration: exitDuration,
          mode: Clutter.AnimationMode.LINEAR,
        });

        return result;
      };

      this.messageTray._hideNotification = this.hideNotificationWrapper;
    }

    iconThemeChanged() {
      this.setNotificationIconName();
      this.loadDndStatus();
    }

    _keepDNDIconVisible() {
      let dndCondition = false;

      switch (this.autohide) {
        case AUTOHIDE.NO:
          dndCondition = this.showThreeIcons && (this.eventsBin.visible || this.mediaIcon.visible);
          break;
        case AUTOHIDE.YES:
          if (this.showThreeIcons) {
            dndCondition = this.showThreeIcons;
          } else {
            dndCondition = !this.showThreeIcons && !this.notificationBin.visible;
          }
          break;
        case AUTOHIDE.DND_OFF:
        default:
          dndCondition = dndCondition;
          break;
      }

      if (dndCondition) {
        this.notificationBin.visible = dndCondition;
        this.visible = dndCondition;
      }
    }

    loadDndStatus() {
      this.isDndOff = this.dndpref.get_boolean("show-banners");
      this.dndItem.setToggleState(!this.isDndOff);
      this.contextDndItem.setToggleState(!this.isDndOff);

      this.blinkIconStopIfBlinking();
      this.manageAutohide();
      this.manageIconChange("none");

      if (this.isDndOff) {
        this.notificationIcon.set_opacity(255);
        this.manageLabel(
          this.notificationCount + !this.showThreeIcons * this.eventsCount,
          this.showThreeIcons * this.eventsCount,
        );
        return false;
      }

      if (this.iconTheme.has_icon("notifications-disabled-symbolic")) {
        this.manageIconChange("dnd");
      }

      [this.notificationLabel.visible, this.eventsLabel.visible] = [false, false];

      return true;
    }

    loadPreferences() {
      this.autohide = this.prefs.get_int("autohide");
      this.mediaSectionToBeShown = this.prefs.get_int("show-media") > 0;
      this.notificationSectionToBeShown = this.prefs.get_int("show-notification") > 0;
      this.eventsSectionToBeShown = this.prefs.get_int("show-events") > 0;
      this.eventsSectionPosition = this.prefs.get_enum("events-position");
      this.hideEmptySpace = this.prefs.get_boolean("autohide-space-beside-calendar");
      this.showEventsInCalendarAlso =
        this.eventsSectionToBeShown && this.eventsSectionPosition !== EVENTS_POSITION.DONT_SHOW;
      this.showEventsSectionIfEmpty = this.prefs.get_boolean("show-events-section-if-empty");
      this.showThreeIcons = this.prefs.get_boolean("individual-icons");
      this.includeEventsCount = this.prefs.get_boolean("include-events-count");
      this.newNotificationAction = this.prefs.get_enum("new-notification");
      this.eventsSectionhere = this.showEventsInCalendarAlso;
      this.showingSections = this.prefs.get_strv("sections-order");
      this.appBlackList = this.prefs.get_strv("name-list");
      this.scriptList = this.prefs.get_strv("script-list");
      this.allowRunningScript = this.prefs.get_boolean("run-script");
      this.blackListAction = this.prefs.get_enum("for-list");
      this.animateIcon = this.prefs.get_boolean("animate-icon");
      this.animateBadge = this.prefs.get_boolean("animate-badge") && !!this.newNotificationAction;
      this.swingTime = this.prefs.get_int("swing-time");
      this.blinkTime = this.prefs.get_int("blink-time");
      this.swingCount = this.prefs.get_int("swing-icon") * 2;
      this.blinkCount = this.prefs.get_int("blink-badge") * 2;
      this.changeIcons = this.prefs.get_boolean("change-icons");
      this.bannerAnimation = this.prefs.get_boolean("banner-animation");
      this.bannerExitAnimation = this.prefs.get_boolean("banner-exit-animation");
      this.bannerDirection = this.prefs.get_string("banner-direction");
      this.bannerDuration = this.prefs.get_int("banner-duration");
      this.bannerCurve = this.prefs.get_string("banner-curve");
      this.bannerTransparency = this.prefs.get_boolean("banner-transparency");
      this.bannerTransparencyLevel = this.prefs.get_int("banner-transparency-level");
      this.CalendarMenuTransparency = this.prefs.get_boolean("calendar-transparency");
      this.MainMenuTransparency = this.prefs.get_boolean("main-menu-transparency");
    }

    manageAutohide() {
      if (!this.menu.isOpen) {
        this.mediaIcon.visible = this.mediaSection._shouldShow() && this.showThreeIcons && this.mediaSectionToBeShown;
        this.eventsBin.visible = this.shouldShowEventsSection() && this.showThreeIcons && this.eventsSectionToBeShown;
        this.notificationBin.visible =
          (this.notificationSection._list.get_children().length && this.notificationSectionToBeShown) ||
          (this.mediaSection._shouldShow() && this.mediaSectionToBeShown && !this.showThreeIcons) ||
          (this.shouldShowEventsSection() && this.eventsSectionToBeShown && !this.showThreeIcons) ||
          !this.isDndOff * this.autohide > 1;
        if (this.mediaIcon.visible || this.eventsBin.visible || this.notificationBin.visible || !this.autohide) {
          this.visible = true;
          this.notificationBin.visible =
            this.mediaIcon.visible || this.eventsBin.visible ? this.notificationBin.visible : true;
          if (!this.isDndOff) this._keepDNDIconVisible();
          return;
        }
        this.visible = false;
        if (!this.isDndOff) this._keepDNDIconVisible();
      } else {
        this.noNotificationsPlaceholder.visible = !(
          (this.mediaSection._shouldShow() && this.mediaSectionToBeShown) ||
          (this.notificationSection._list.get_children().length && this.notificationSectionToBeShown) ||
          ((this.shouldShowEventsSection() || this.showEventsSectionIfEmpty) && this.eventsSectionToBeShown)
        );
        this.box.style_class = this.noNotificationsPlaceholder.visible
          ? "notification-center-message-list-empty"
          : "notification-center-message-list";
      }
    }

    manageEvents(action) {
      this.eventsSection.visible = this.showEventsSectionIfEmpty || this.shouldShowEventsSection();
      if (this.showEventsInCalendarAlso == true) {
        switch (action) {
          case EVENTS_ACTION.SHOW_IN_NOTIFICATIONS:
            if (this.eventsSectionhere == true) return;
            this.removeSection(this.eventsSection);
            this.box.insert_child_at_index(this.eventsSection, this.showingSections.indexOf("events"));
            this.eventsSectionhere = true;
            return;
          case EVENTS_ACTION.SHOW_IN_CALENDAR:
            if (this.eventsSectionhere == false) return;
            this.box.remove_child(this.box.get_children()[this.showingSections.indexOf("events")]);
            this.newEventsSectionParent.insert_child_at_index(this.eventsSection, this.eventsSectionPosition);
            this.eventsSectionhere = false;
            return;
        }
      }
    }

    manageLabel(nCount, eCount) {
      this.notificationLabel.visible = nCount * this.newNotificationAction;
      this.eventsLabel.visible = eCount * this.newNotificationAction && this.shouldShowEventsSection() > 0;

      if (this.changeIcons) {
        const typeIcon = nCount > 0 || eCount > 0 ? "notifications" : "empty";
        this.manageIconChange(typeIcon);
      }

      if (this.newNotificationAction === NEW_NOTIFICATION.COUNT) {
        if (nCount > 0) {
          this.notificationLabel.text = nCount.toString();
          this.notificationLabel.add_style_class_name("count");
        }
        if (eCount > 0) {
          this.eventsLabel.text = eCount.toString();
          this.eventsLabel.add_style_class_name("count");
        }
      }
    }

    manageIconChange(typeIcon) {
      switch (typeIcon) {
        case "dnd":
          this.notificationIcon.icon_name = "notifications-disabled-symbolic";
          break;
        case "empty":
          this.notificationIcon.icon_name = "preferences-system-notifications-symbolic";
          break;
        case "notifications":
          this.notificationIcon.icon_name = "no-notifications-symbolic";
          break;
        case "normal":
          this.notificationIconName = "no-notifications-symbolic";
          break;
        case "legacy":
          this.notificationIconName = "preferences-system-notifications-symbolic";
          break;
        default:
          this.notificationIcon.icon_name = this.notificationIconName;
          break;
      }
    }

    middleClickDndToggle(actor, event) {
      if (event.get_button() === Clutter.BUTTON_MIDDLE) {
        if (this.menu.isOpen) {
          this.menu.actor.visible = false;
          this.menu.close(true);
        }

        this.dndToggle();
        return Clutter.EVENT_STOP;
      }
    }

    newNotif(messageType) {
      switch (messageType) {
        case "media":
          this.mediaCount++;
          break;
        case "notification":
          this.notificationCount = this.notificationCount + !this.menu.isOpen;
          const source = Main.messageTray.getSources();
          const applicationIndex = this.appBlackList.indexOf(source[source.length - 1].title);
          if (this.allowRunningScript && applicationIndex > 0 && this.scriptList[applicationIndex] != "") {
            Util.spawn(["sh", this.scriptList[applicationIndex]]);
          }
          if (this.isDndOff) {
            if (applicationIndex > -1) {
              switch (this.blackListAction) {
                case BLACKLIST_ACTION.BOTH:
                case BLACKLIST_ACTION.BANNER:
                  this.notificationCount--;
              }
            }
            if (this.animateIcon) {
              this.animateOnNewNotification(this.swingCount);
            } else {
              if (this.animateBadge) this.animateOnNewNotification(0);
            }
          }
          break;
        case "events":
          [this.seenEvents, this.eventsCount] = [
            Main.panel.statusArea.dateMenu.menu.isOpen ? this.seenEvents : false,
            this.shouldShowEventsSection() * !this.menu.isOpen,
          ];
          break;
      }
      this.resetIndicator();
    }

    _onOpenStateChanged(menu, open) {
      super._onOpenStateChanged(menu, open);

      if (!open) {
        this.resetIndicator();
        return;
      }
      Main.panel.statusArea.dateMenu._calendar.setDate(new Date());
      this.manageEvents(EVENTS_ACTION.SHOW_IN_NOTIFICATIONS);
      [this.mediaSection.visible, this.notificationSection.visible] = [
        this.mediaSection._shouldShow(),
        this.notificationSection._list.get_children().length,
      ];
      this.blinkIconStopIfBlinking();

      if (!this.showLabel) {
        this.notificationCount = 0;
        this.eventsCount = 0;
      }
      this.seenEvents = true;
      this.resetIndicator();
    }

    registerKeybindings() {
      Main.wm.addKeybinding(
        "indicator-shortcut",
        this.prefs,
        Meta.KeyBindingFlags.NONE,
        Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW | Shell.ActionMode.POPUP,
        () => {
          this.notificationBin.visible = !(this.mediaIcon.visible || this.eventsBin.visible);
          this.visible = true;
          this.menu.toggle();
        },
      );

      Main.wm.addKeybinding(
        "dnd-toggle-shortcut",
        this.prefs,
        Meta.KeyBindingFlags.NONE,
        Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW | Shell.ActionMode.POPUP,
        () => {
          this.dndToggle();
        },
      );

      Main.wm.addKeybinding(
        "notifs-clear-shortcut",
        this.prefs,
        Meta.KeyBindingFlags.NONE,
        Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW | Shell.ActionMode.POPUP,
        () => {
          this.notificationSection.clear();
        },
      );
    }

    remNotif(messageType) {
      switch (messageType) {
        case "media":
          this.mediaCount--;
          break;
        case "notification":
          this.notificationCount > 0 ? this.notificationCount-- : 0;
          break;
        case "events":
          this.eventsCount = this.shouldShowEventsSection();
          break;
      }
      this.resetIndicator();
    }

    removeSection(section) {
      if (section == this.eventsSection) {
        this.newEventsSectionParent.remove_child(this.eventsSection);
        return;
      }

      this._messageList._sectionList.remove_child(section);
      this._messageList._sync();
    }

    resetIndicator() {
      this.manageAutohide();
      this.clearButton.visible = this.notificationSection._canClear && this.notificationSectionToBeShown;
      this.eventsCount = this.eventsCount * this.includeEventsCount;
      if (this.isDndOff) {
        this.manageLabel(
          this.notificationCount + !this.showThreeIcons * this.eventsCount,
          this.showThreeIcons * this.eventsCount,
        );
      }
    }

    _removeTransparencyPanels() {
      if (this.CalendarMenuTransparency) {
        Main.panel.statusArea.dateMenu.menu.actor.remove_style_class_name("notification-center-calendar");
      }
      if (this.MainMenuTransparency) {
        this.menu.actor.remove_style_class_name("notification-center-main");
        this.contextMenu.actor.remove_style_class_name("notification-center-context-menu");
      }
    }

    _restoreAllBannerTransparency() {
      for (const banner of this.bannerTransparencyStates.keys()) {
        this._restoreBannerTransparency(banner);
      }
    }

    _restoreBannerAnimationWrappers() {
      const wrappers = [
        {
          name: "_showNotification",
          wrapper: this.showNotificationWrapper,
          descriptor: this.originalShowNotificationDescriptor,
        },
        {
          name: "_updateShowingNotification",
          wrapper: this.updateShowingNotificationWrapper,
          descriptor: this.originalUpdateShowingNotificationDescriptor,
        },
        {
          name: "_hideNotification",
          wrapper: this.hideNotificationWrapper,
          descriptor: this.originalHideNotificationDescriptor,
        },
      ];

      for (const { name, wrapper, descriptor } of wrappers) {
        if (this.messageTray[name] !== wrapper) {
          continue;
        }

        if (descriptor) {
          Object.defineProperty(this.messageTray, name, descriptor);
        } else {
          delete this.messageTray[name];
        }
      }

      this.showNotificationWrapper = null;
      this.updateShowingNotificationWrapper = null;
      this.hideNotificationWrapper = null;
    }

    _restoreBannerPosition() {
      const bannerBin = Main.messageTray._bannerBin;

      Main.messageTray.bannerAlignment = Clutter.ActorAlign.CENTER;
      bannerBin.set_y_align(Clutter.ActorAlign.START);

      if (this.bannerExitAnimation) {
        bannerBin.remove_transition("translation_x");
        bannerBin.remove_transition("translation_y");

        bannerBin.translation_x = 0;
        bannerBin.translation_y = 0;
      }
    }

    _restoreBannerTransparency(banner) {
      const state = this.bannerTransparencyStates.get(banner);

      if (!state) return;

      banner.set_style(state.originalStyle);

      if (!state.hadStyleClass) {
        banner.remove_style_class_name("notification-center-banner");
      }

      banner.disconnectObject(this);

      this.bannerTransparencyStates.delete(banner);
    }

    setNotificationIconName() {
      const type = this.iconTheme.has_icon("no-notifications-symbolic") ? "legacy" : "normal";
      this.manageIconChange(type);
    }

    shouldShowEventsSection() {
      if (this.eventsSection._eventsList.get_children().length !== 0) {
        return this.eventsSection._eventsList.get_children()[0].style_class == "event-placeholder"
          ? 0
          : this.eventsSection._eventsList.get_children().length;
      } else {
        return 0;
      }
    }

    _showOSDNotification(isEnabled) {
      const icon = new Gio.ThemedIcon({ name: this.notificationIcon.icon_name });
      const label = isEnabled ? _("Do Not Disturb mode enabled") : _("Do Not Disturb mode disabled");
      const index = Main.layoutManager.primaryIndex;

      if (Main.osdWindowManager.showOne) {
        Main.osdWindowManager.showOne(index, icon, label);
      } else {
        Main.osdWindowManager.show(index, icon, label);
      }
    }

    showPreviewNotification() {
      if (this._previewNotificationSource) {
        this._previewNotificationSource.destroy();
      }

      const message = {
        title: "Re: Notification Center",
        iconApp: "no-notifications-symbolic",
        iconName: "applications-science-symbolic",
        body: _("This is a test notification."),
      };

      const isModernMessageTray = typeof MessageTray.Source.prototype.addNotification === "function";

      if (isModernMessageTray) {
        message.source = new MessageTray.Source({
          title: message.title,
          iconName: message.iconApp,
        });
        message.notification = new MessageTray.Notification({
          source: message.source,
          title: message.title,
          iconName: message.iconName,
          body: message.body,
          isTransient: true,
        });
      } else {
        message.source = new MessageTray.Source(message.title, message.iconName);
        message.notification = new MessageTray.Notification(message.source, message.title, message.body, {});
        message.notification.setTransient(true);
      }

      message.source.connectObject(
        "destroy",
        () => {
          if (this._previewNotificationSource === message.source) {
            this._previewNotificationSource = null;
          }
        },
        this,
      );

      this._previewNotificationSource = message.source;
      Main.messageTray.add(message.source);

      if (isModernMessageTray) {
        message.source.addNotification(message.notification);
      } else {
        message.source.showNotification(message.notification);
      }
    }

    startNotificationCenter() {
      this._indicator.add_child(this.mediaIcon);
      this._indicator.add_child(this.eventsBin);
      this._indicator.add_child(this.notificationBin);
      this.eventsBin.add_child(this.eventsIcon);
      this.eventsBin.add_child(this.eventsLabel);
      this.notificationBin.add_child(this.notificationIcon);
      this.notificationBin.add_child(this.notificationLabel);

      this.contextMenu.addMenuItem(this.contextDndItem);
      this.contextMenu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
      this.contextMenu.addMenuItem(this.contextClearItem);
      this.contextMenu.addMenuItem(this.contextPreferencesItem);

      this.contextDndItem.connectObject("toggled", () => this.dndToggle(), this);
      this.contextPreferencesItem.connectObject("activate", () => this.openPreferences(), this);
      this.contextClearItem.connectObject("activate", () => this.notificationSection.clear(), this);

      this.setNotificationIconName();
      this.textureCache.connectObject("icon-theme-changed", this.iconThemeChanged.bind(this), this);

      this.add_child(this._indicator);
      Main.panel.addToStatusArea(
        "NotificationCenter",
        this,
        this.prefs.get_int("indicator-index"),
        this.prefs.get_string("indicator-pos"),
      );

      Main.uiGroup.add_child(this.contextMenu.actor);
      this.contextMenu.actor.close();
      Main.panel.menuManager.addMenu(this.contextMenu);
      this.contextMenu.connectObject("open-state-changed", () => this._syncActiveState(), this);

      this._applyTransparencyPanels();
      this.eventsSection.allowed = true;
      if (this.eventsSectionPosition === EVENTS_POSITION.BESIDE) {
        this.newEventsSectionParent.remove_child(this.eventsSection);
        this.newEventsSectionParent = this._messageList._sectionList;
        this.newEventsSectionParent.insert_child_at_index(this.eventsSection, 2);
      }
      if (this.showingSections.length == 3 && !this.showEventsInCalendarAlso) {
        this.dateMenuVbox.style = "border-width: 0px";
      }
      this._messageListParent.remove_child(this._messageList);
      if (this.prefs.get_boolean("calendar-on-left")) {
        this._messageListParent.insert_child_at_index(this._messageList, 1);
        this._messageList.add_style_class_name("notification-center-message-list-vbox");
      } else {
        this._messageListParent.insert_child_at_index(this._messageList, 0);
      }

      const addedSignal = this._getSignalLookup(true);
      const removedSignal = this._getSignalLookup(false);
      for (let i = 0; i < this.showingSections.length; i++) {
        if (this.showingSections[i] == "events") {
          this.newEventsSectionParent.remove_child(this.eventsSection);
          this.box.add_child(this.eventsSection);
          this.eventsSection._eventsList.connectObject(
            addedSignal,
            () => this.newNotif(this.showingSections[i]),
            removedSignal,
            () => this.remNotif(this.showingSections[i]),
            this,
          );
          this.eventsSection.setDate(new Date());
        } else {
          this.removeSection(this[this.showingSections[i] + "Section"]);
          this.box.add_child(this[this.showingSections[i] + "Section"]);
          this[this.showingSections[i] + "Section"]._list.connectObject(
            addedSignal,
            () => this.newNotif(this.showingSections[i]),
            removedSignal,
            () => this.remNotif(this.showingSections[i]),
            this,
          );
          this[this.showingSections[i] + "Section"].add_style_class_name("notification-center-message-list-section");
        }
      }

      this.scrollView._delegate = this;
      if (this.scrollView.add_actor) {
        this.scrollView.add_actor(this.box);
      } else {
        this.scrollView.set_child(this.box);
      }
      this.noNotificationsPlaceholder.add_child(this.noNotificationsIcon);
      this.noNotificationsPlaceholder.add_child(this.noNotificationLabel);
      this.box.add_child(this.noNotificationsPlaceholder);
      this.menu.box.add_child(this.scrollView);

      const clearButtonPos = this.prefs.get_enum("clear-button-alignment");
      if (clearButtonPos !== CLEAR_BUTTON_ALIGNMENT.HIDE) {
        this.clearButton.connectObject(
          "clicked",
          () => {
            this.notificationSection.clear();
          },
          this,
        );
        this.clearButton.set_x_align(1 + clearButtonPos);
        this.menu.box.add_child(this.clearButton);
      }
      this._messageList._clearButton.opacity = 255 * !this.notificationSectionToBeShown;

      const dndPosition = this.prefs.get_enum("dnd-position");
      if (dndPosition !== DND_POSITION.NONE) {
        this.dndItem.connectObject("toggled", () => this.dndToggle(), this);
        this._messageList._dndSwitch.visible = false;
        this._messageList._dndButton.label_actor.visible = false;
      }

      switch (dndPosition) {
        case DND_POSITION.TOP:
          this.dndItem._delegate = this;
          this.menu.box.insert_child_at_index(new PopupMenu.PopupSeparatorMenuItem(), 0);
          this.menu.box.insert_child_at_index(this.dndItem, 0);
          break;
        case DND_POSITION.BOTTOM:
          this.menu.box.add_child(new PopupMenu.PopupSeparatorMenuItem());
          this.menu.box.add_child(this.dndItem);
      }

      this.loadDndStatus();
      this.resetIndicator();

      const [bannerPosY, bannerPosX] = this.prefs.get_string("banner-pos");
      Main.messageTray._bannerBin.set_y_align(bannerPosY);
      Main.messageTray.bannerAlignment = bannerPosX;

      Main.panel.statusArea.dateMenu.get_children()[0].remove_child(Main.panel.statusArea.dateMenu._indicator);
      this.dtActors = Main.panel.statusArea.dateMenu.get_children()[0].get_children();
      Main.panel.statusArea.dateMenu.get_children()[0].remove_child(this.dtActors[0]);

      this.registerKeybindings();

      this.dndpref.connectObject(
        "changed::show-banners",
        () => {
          const condition = this.loadDndStatus();
          this._showOSDNotification(condition);
        },
        this,
      );

      if (this.prefs.get_boolean("middle-click-dnd")) {
        this.connectObject("button-press-event", (actor, event) => this.middleClickDndToggle(actor, event), this);
      }

      Main.panel.statusArea.dateMenu._calendar.connectObject(
        "selected-date-changed",
        (calendar, datetime) => {
          this._messageList.get_parent().get_parent().layout_manager.frozen = false;
          switch (this.eventsSectionPosition) {
            case EVENTS_POSITION.BESIDE:
              [this.eventsSection.visible, this.dateMenuVbox.style] = [
                this.showEventsSectionIfEmpty || this.shouldShowEventsSection(),
                "",
              ];
              this._messageList._sync();
              return;
            case EVENTS_POSITION.BELOW:
              this.eventsSection.visible = this.showEventsSectionIfEmpty || this.shouldShowEventsSection();
          }
        },
        this,
      );

      Main.panel.statusArea.dateMenu.menu.connectObject(
        "open-state-changed",
        () => {
          if (Main.panel.statusArea.dateMenu.menu.isOpen) {
            if (this.eventsSectionPosition !== EVENTS_POSITION.DONT_SHOW) {
              this.manageEvents(EVENTS_ACTION.SHOW_IN_CALENDAR);
              if (this.showLabel == false) {
                this.eventsCount = 0;
              }
              this.resetIndicator();
            }
            this._messageList._sync();
            if (this.hideEmptySpace) {
              this._messageList.visible = !this._messageList._placeholder.visible;
            }
            this.dateMenuVbox.style = this._messageList.visible ? "" : "border-width: 0px";
          } else {
            Main.panel.statusArea.dateMenu._calendar.setDate(new Date());
            this.eventsCount = this.seenEvents ? 0 : this.eventsCount;
            this.resetIndicator();
          }
        },
        this,
      );

      if (this.prefs.get_boolean("autoclose-menu")) {
        global.display.connectObject(
          "notify::focus-window",
          () => {
            if (global.display.focus_window != null && this.menu.isOpen) {
              this.menu.close(true);
            }
          },
          this,
        );
      }

      Main.panel.statusArea.dateMenu._date.visible = !this.prefs.get_boolean("hide-date-section");
      if (this.prefs.get_boolean("hide-weather-section")) {
        this.originalEventsSectionParent.remove_child(Main.panel.statusArea.dateMenu._weatherItem);
      }
      if (this.prefs.get_boolean("hide-clock-section")) {
        this.originalEventsSectionParent.remove_child(Main.panel.statusArea.dateMenu._clocksItem);
      }

      [
        "banner-animation",
        "banner-exit-animation",
        "banner-direction",
        "banner-duration",
        "banner-curve",
        "banner-transparency",
        "banner-transparency-level",
      ].forEach((key) => {
        this.prefs.connectObject(
          `changed::${key}`,
          () => {
            this.loadPreferences();
            this._updateAllBannerTransparency();
          },
          this,
        );
      });

      this._installShowNotificationWrapper();
      this._installUpdateShowingNotificationWrapper();
      this._installHideNotificationWrapper();
    }

    _syncActiveState() {
      const isMenuOpen = this.menu.isOpen || this.contextMenu.isOpen;

      if (isMenuOpen) {
        this.add_style_pseudo_class("active");
      } else {
        this.remove_style_pseudo_class("active");
      }
    }

    _updateAllBannerTransparency() {
      for (const banner of this.bannerTransparencyStates.keys()) {
        this._applyBannerTransparency(banner);
      }
    }

    _updateBannerTransparency(banner) {
      const state = this.bannerTransparencyStates.get(banner);

      if (!state) return;

      const alpha = state.hovered ? ANIMATES.BANNER_HOVER_OPACITY : 1 - this.bannerTransparencyLevel / 100;

      const backgroundColor = `rgba(
        ${Math.round(state.red)},
        ${Math.round(state.green)},
        ${Math.round(state.blue)},
        ${alpha}
        )`;

      banner.set_style(
        [
          state.originalStyle,
          `background-color: ${backgroundColor};`,
          `transition-duration: ${ANIMATES.BANNER_TRANSPARENCY_TRANSITION_DURATION_MS}ms;`,
        ]
          .filter(Boolean)
          .join(" "),
      );
    }

    vfunc_event(event) {
      if (event.type() === Clutter.EventType.BUTTON_PRESS && event.get_button() === Clutter.BUTTON_SECONDARY) {
        this.contextMenu.open();
        return Clutter.EVENT_STOP;
      }

      return super.vfunc_event(event);
    }

    undoChanges() {
      this.prefs.disconnectObject(this);
      this._restoreAllBannerTransparency();
      this._restoreBannerAnimationWrappers();
      this._destroyPreviewNotification();
      this._removeTransparencyPanels();

      if (this.contextMenu) {
        this.contextMenu.disconnectObject(this);
        this.contextMenu.destroy();
        this.contextMenu = null;
      }

      if (this._indicator.get_children().length == 0) return;

      this.blinkIconStopIfBlinking();
      this._messageListParent.remove_child(this._messageList);
      this._messageListParent.insert_child_at_index(this._messageList, 0);
      this.dateMenuVbox.style = "";
      this._messageList.remove_style_class_name("notification-center-message-list-vbox");
      [this._messageList._dndSwitch.visible, this._messageList._dndButton.label_actor.visible] = [true, true];

      this.manageEvents(EVENTS_ACTION.SHOW_IN_NOTIFICATIONS);

      let len = this.showingSections.length;
      while (len != 0) {
        if (this.showingSections[len - 1] == "events") {
          this.eventsSection._eventsList.disconnectObject(this);
          this.box.remove_child(this.box.get_children()[len - 1]);
          this.newEventsSectionParent.add_child(this.eventsSection);
        } else {
          this[this.showingSections[len - 1] + "Section"]._list.disconnectObject(this);
          this.box.remove_child(this.box.get_children()[len - 1]);
          this._messageList._addSection(this[this.showingSections[len - 1] + "Section"]);
        }
        this[this.showingSections[len - 1] + "Section"].remove_style_class_name(
          "notification-center-message-list-section",
        );
        len--;
      }

      this.eventsSection.allowed = false;
      [this.mediaSection.visible, this.notificationSection.visible, this.eventsSection.visible] = [true, true, true];
      this.removeSection(this.mediaSection);
      this.removeSection(this.notificationSection);
      this.removeSection(this.eventsSection);

      this._messageList._addSection(this.mediaSection);
      this._messageList._addSection(this.notificationSection);
      this.originalEventsSectionParent.insert_child_at_index(this.eventsSection, 0);
      this._messageList._clearButton.opacity = 255;
      this._restoreBannerPosition();

      Main.panel.statusArea.dateMenu.menu.disconnectObject(this);
      Main.panel.statusArea.dateMenu._calendar.disconnectObject(this);
      global.display.disconnectObject(this);
      this.dndpref.disconnectObject(this);
      this.dndItem.disconnectObject(this);
      this.textureCache.disconnectObject(this);
      this.disconnectObject(this);
      this.dndItem.destroy();

      Main.panel.statusArea.dateMenu.get_children()[0].insert_child_at_index(this.dtActors[0], 0);
      Main.panel.statusArea.dateMenu
        .get_children()[0]
        .insert_child_at_index(Main.panel.statusArea.dateMenu._indicator, 2);

      if (Main.panel.statusArea.dateMenu._clocksItem.get_parent() == null) {
        this.originalEventsSectionParent.insert_child_at_index(Main.panel.statusArea.dateMenu._clocksItem, 1);
      }
      if (Main.panel.statusArea.dateMenu._weatherItem.get_parent() == null) {
        this.originalEventsSectionParent.insert_child_at_index(Main.panel.statusArea.dateMenu._weatherItem, 2);
      }

      ["indicator-shortcut", "dnd-toggle-shortcut", "notifs-clear-shortcut"].forEach((keybinding) => {
        Main.wm.removeKeybinding(keybinding);
      });

      Main.panel.statusArea.dateMenu._date.visible = true;

      this.notificationLabel.destroy();
      this.notificationIcon.destroy();
      this.eventsLabel.destroy();
      this.eventsIcon.destroy();
      this.notificationBin.destroy();
      this.eventsBin.destroy();
      this.mediaIcon.destroy();
      this._indicator.destroy();

      this.clearButton.destroy();
      this.box.destroy();
      this.scrollView.destroy();
      this.contextDndItem = null;
      this.contextPreferencesItem = null;
      this.contextClearItem = null;
    }
  },
);
