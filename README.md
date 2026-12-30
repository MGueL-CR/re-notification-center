<div align="center">
  <img src=eicon.png>
  <h1 align="center">Re: Notification Center</h1>
  <p align="center"><b>Version:</b> <big><code>2.1.0</code></big></p>
  <p align="center">A GNOME Shell extension for detaching notification center and customization.</p>
  <p align="center">Re: Notification Center is a continuation of the original Notification Center project by Selenium-H,
    focused on maintaining compatibility with newer GNOME Shell releases while preserving the original experience.</p>
</div>

<br>
<h2 align="center">Versions, Branches & Compatibility</h2>
<div align="center">
  <table style="border:none; border-collapse: collapse;" width="100%;">
    <thead>
      <tr style="border:none; border-bottom: 2px solid">
        <th style="border:none;">Branch</th>
        <th style="border:none;">GNOME Shell</th>
        <th style="border:none;">Re: Notification Center</th>
        <th style="border:none;">Latest tag</th>
        <th style="border:none;">Status</th>
      </tr>
    </thead>
    <tbody style="border:none; border-bottom: 1px solid;">
      <tr>
        <td style="border:none;"><code>master</code></td>
        <td style="border:none;" align="right">45</td>
        <td style="border:none;" align="center">2.1.0</td>
        <td style="border:none;" align="center"><code>2.1.0</code></td>
        <td style="border:none;">Stable</td>
      </tr>
      <tr>
        <td style="border:none;"><code>develop</code></td>
        <td style="border:none;" align="right">46</td>
        <td style="border:none;" align="center">Next version</td>
        <td style="border:none;" align="center">—</td>
        <td style="border:none;">In development</td>
      </tr>
      <tr>
        <td style="border:none;"><code>gnome-40</code></td>
        <td style="border:none;" align="right">3.38*</td>
        <td style="border:none;" align="center">1.0.0*</td>
        <td style="border:none;" align="center"><code>v1.0.0</code></td>
        <td style="border:none;">Available</td>
      </tr>
      <tr>
        <td style="border:none;"><code>gnome-40</code></td>
        <td style="border:none;" align="right">40</td>
        <td style="border:none;" align="center">1.0.0</td>
        <td style="border:none;" align="center"><code>v1.0.0</code></td>
        <td style="border:none;">Available</td>
      </tr>
      <tr>
        <td style="border:none;"><code>gnome-41</code></td>
        <td style="border:none;" align="right">41</td>
        <td style="border:none;" align="center">—</td>
        <td style="border:none;" align="center">—</td>
        <td style="border:none;">On hold</td>
      </tr>
      <tr>
        <td style="border:none;"><code>gnome-42</code></td>
        <td style="border:none;" align="right">42</td>
        <td style="border:none;" align="center">—</td>
        <td style="border:none;" align="center">—</td>
        <td style="border:none;">On hold</td>
      </tr>
      <tr>
        <td style="border:none;"><code>gnome-43</code></td>
        <td style="border:none;" align="right">43</td>
        <td style="border:none;" align="center">—</td>
        <td style="border:none;" align="center">—</td>
        <td style="border:none;">On hold</td>
      </tr>
      <tr>
        <td style="border:none;"><code>gnome-44</code></td>
        <td style="border:none;" align="right">44</td>
        <td style="border:none;" align="center">—</td>
        <td style="border:none;" align="center">—</td>
        <td style="border:none;">On hold</td>
      </tr>
      <tr>
        <td style="border:none;"><code>gnome-45</code></td>
        <td style="border:none;" align="right">45</td>
        <td style="border:none;" align="center">2.1.0</td>
        <td style="border:none;" align="center"><code>2.1.0</code></td>
        <td style="border:none;">Maintenance</td>
      </tr>
    </tbody>
  </table>
  <p><small>* GNOME 3.38 compatibility was verified using the GNOME 40 release codebase. No separate
      <code>gnome-38</code> branch is maintained.</small></p>
</div>

<br>
<h2 align="center"> Customizations</h2>

![Original Calendar](extras/Screenshots/Screenshot01.png)

---

![Custom Calendar](extras/Screenshots/Screenshot02.png)

---

![Notification Center](extras/Screenshots/Screenshot03.png)

---

![Position of the notification banner](extras/Screenshots/Screenshot04.png)

---

![Notification Center Full](extras/Screenshots/Screenshot05.png)

---

<div align="center">
<img src="extras/Screenshots/Screenshot06.png" alt="About Preferences">
</div>

<br>
<h2 align="center">Branching strategy</h2>

The project follows a version-oriented branching strategy:

- `master`**:** Always represents the latest stable release of Re: Notification Center.
- `develop`**:** Main development branch for the next GNOME Shell version.
- `gnome-*`**:** Version-specific branches used to develop, maintain, and preserve compatibility with their respective GNOME Shell releases.

During the development of a new GNOME Shell version, the previous stable version may continue receiving bug fixes and improvements through its corresponding branch. Changes that affect the current stable release are integrated into `master` and published with a new version tag.

Changes can be transferred between branches in either direction when they are compatible with both versions. When a change is specific to one version, its applicability to the other version must be evaluated separately. If the same issue is present, an appropriate fix should be implemented for that version.

Once the new GNOME Shell version is officially released, `master` is updated to represent that release. The previous version-specific branch then becomes an independent maintenance branch. Subsequent changes specific to that older version remain in its branch and do not update `master`.

<br>
<h2 align="center">Compatibility and publication policy</h2>

GNOME 45 and later are the primary target versions and are intended for publication on GNOME Extensions (EGO). GNOME 40–44 may continue to receive development on GitHub as a secondary priority, but are not intended for EGO publication.

<div align="center" width="100%;">
  <table style="border:none; border-collapse: collapse;" width="100%;">
    <thead width: 100%;">
      <tr>
        <th>Concept</th>
        <th>GNOME 45+</th>
        <th>GNOME 40 – 44</th>
      </tr>
    </thead>
    <tbody width: 100%;">
      <tr>
        <td>Development on GitHub</td>
        <td>Yes</td>
        <td>Yes</td>
      </tr>
      <tr>
        <td>Current priority</td>
        <td>Primary</td>
        <td>Secondary</td>
      </tr>
      <tr>
        <td>Intended for publication on EGO</td>
        <td>Yes</td>
        <td>No</td>
      </tr>
      <tr>
        <td>ESM migration</td>
        <td>Required</td>
        <td>Not necessarily</td>
      </tr>
      <tr>
        <td>EGO release validation</td>
        <td>Required</td>
        <td>Not planned</td>
      </tr>
    </tbody>
  </table>
</div>

<p align="center"><em><b>GNOME 40–44</b> branches are currently on hold while development focuses on newer GNOME Shell versions.</em></p>

<br>
<h2 align="center">Installations</h2>

### GNOME Shell Extension Website

Get this extension from ~~[here](#)~~ <mark>\*\* Pending</mark></td>

### Github

1. Download/clone this repository and extract `.zip` file.

1. Open `Terminal` in extracted folder and run:
   ```
   chmod +x extras/INSTALL.sh && ./extras/INSTALL.sh
   ```
1. Restart `GNOME Shell`.
   - In `Xorg`, press <kbd>Alt</kbd>+<kbd>F2</kbd>, press <kbd>r</kbd>, press <kbd>Enter</kbd>.
   - In `Wayland`, log out and log in back.
1. Enable it in `GNOME Tweaks` or `Extensions` application.

<br>
<h2 align="center">Credits</h2>

<p>This extension is inspired from:</p>

- **Notification Center** by _Selenium-H_

  > [Github](https://github.com/Selenium-H/Notification-Center) | [Extension](https://extensions.gnome.org/extension/1526/notification-centerselenium-h/)

- **Transparent Notification** by _ipaq3870_

  > [Github](https://github.com/ipaq3870/gsext-transparent-notification) | [Extension](https://extensions.gnome.org/extension/1080/transparent-notification/)

- **Notification Banner Reloaded** by _Marcin Jakubowski_
  > [Github](https://github.com/marcinjakubowski/notification-position-reloaded) | [Extension](https://extensions.gnome.org/extension/4651/notification-banner-reloaded/)
