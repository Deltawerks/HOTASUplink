# HOTAS Uplink by DeltaWerks

Configure your flight controls in 3D and apply your bindings to Star Citizen. HOTAS Uplink reads your active game profile, shows each assignment on the physical control, and lets you save, apply and restore layouts.

**On Windows, click the green Code button → Download ZIP.** Choose **Extract All**, open the extracted **HOTASUplink-main** folder, and double-click **HOTAS Uplink.exe**. The Windows x64 ZIP includes the runtime and works offline from the first launch. No installer or second download is needed.

You can also get the **Windows ZIP** from [GitHub Releases](https://github.com/Deltawerks/HOTASUplink-Downloads/releases/latest). Choose the asset ending in `-win32-x64.zip`. Keep the EXE and its neighboring files together.

**Using 0.11.0?** Download the Windows ZIP once, extract it into a fresh folder and update your shortcut to the new EXE. Your game bindings stay in place. On 0.10.1, open the app to update automatically or use **Settings → App updates**.

**Free to use for any purpose from 0.11.0.** You can use it at work, make videos and stream it. Share this page and your own layouts. The [licence](LICENSE) reserves the application source and prohibits redistributing copies, selling access and making or selling derivatives. Earlier grants, third-party rights and required library permissions remain in effect.

The app includes Electron, which uses [FFmpeg](https://ffmpeg.org/) under [LGPL 2.1 or later](LICENSE-LGPL-2.1.txt). [Download the matching FFmpeg source](https://github.com/Deltawerks/HOTASUplink-Downloads/releases/download/v0.11.2/FFmpeg-electron-45.4.1-win32-x64-both-sources.zip) and [other covered sources](https://github.com/Deltawerks/HOTASUplink-Downloads/releases/download/v0.11.2/Electron-45.4.1-Chromium-156.0.8078.100-component-sources.zip) free from our release. Electron includes Blink/WebKit library code under GNU Library GPL v2 and GNU Lesser GPL v2.1. See [third-party notices](ASSET-NOTICES.md) for details. GitHub’s automatic “Source code” links contain this downloads page and its Windows payload.

The third-party source archives are optional for developers. See [library replacement instructions](ASSET-NOTICES.md) for custom builds.

## Supported controls

Choose your controller setup in the app. Each includes a starter layout you can explore before connecting the hardware. **New to sticks?** Select **Start in Flight School** on the welcome screen to build a layout one control at a time.

- **Thrustmaster T.16000M FCS Space Sim Duo**, with optional Apache Button Box
- **VKB Gladiator EVO right stick and left Omni-Throttle**, with optional GNX SEM
- **VIRPIL VPC Constellation ALPHA Prime pair** on MT-50CM3 bases, with optional R1-FALCON pedals
- **Logitech / Saitek X56 Rhino HOTAS** with a left split throttle and right flight stick
- **Thrustmaster Sol-R 2 HOSAS Space Sim Duo** with optional Logitech G Pro Flight Rudder Pedals

All supported controllers have detailed 3D models, including both SOL-R 2 sticks and both optional pedal sets. The screenshot shows the VKB setup with example bindings.

![Desk view showing an example two-stick layout, the SEM module, and labels attached to their controls](docs/desk-view.png)

## Flight School

![First Flight highlights the left T.16000M stick and explains how to strafe up and down](docs/flight-school.png)

1. Open **Controls → Flight School**. Check **Build from** at the top. Choose your active game profile or a saved layout to keep your current bindings. If you have no profile yet, start with **New pilot layout**. Check **Joystick slots** if Uplink needs help matching your hardware to the game.
2. Start with **First Flight**. Learn to move, steer, brake, boost, request landing and operate the gear. Click an action to find its control in 3D. Accept the suggestion, select another free input, or skip it. To plan the package in one step, choose **Add recommended binds**.
3. **Binding readiness** shows existing and planned controls separately. Add **Everyday Pilot**, **Combat Ready**, **Advanced Combat**, **Industrial** or **Ground Vehicles** whenever you need them. Available actions depend on the installed game catalog. You can preview the basics offline.
4. Choose **Review & save…**. Check the additions, give the copy a new name and choose **Save new profile**. Flight School creates a separate XML in `Controls/Mappings`. Existing files stay untouched. If the game changed your source, **Reload and recheck** keeps only the choices that still fit.

Saving opens the copy in Uplink. To fly with it, select the profile in Star Citizen under **Control Profiles** or review **Apply for next launch** with the game closed. Choosing a blank layout or starter as your base builds a separate setup. Use your current profile as the base to carry your existing assignments forward.

## Open the viewer

Extract the Windows ZIP and open **HOTAS Uplink.exe** inside the extracted folder. Keep the executable with its neighboring files. You can browse saved bindings with the controllers unplugged.

HOTAS Uplink checks for updates when you open the Windows app. It downloads the latest release, checks the ZIP against GitHub’s SHA-256 digest and restarts automatically. Choose **Open current version** to skip the wait. If GitHub is unavailable, Uplink opens your installed version. Your shortcut, settings and layouts stay in place.

**What’s new** shows the releases you missed in one window, newest first. Close it to mark them as read. The notes work offline. Open **Settings → App updates → What’s new** to browse the full history. You can also turn off automatic updates or check manually there.

For mouse-only editing with software graphics, open **HOTAS Uplink - Compatibility.cmd** in the same folder. This mode skips the Windows joystick reader. You can select controls, search actions and save layouts. Close the app before switching launch modes.

On first launch, the welcome guide shows how to view, edit, save and apply bindings. Choose your stick pair to open the desk view. If you upgrade from 0.6.0 or earlier, you’ll see the guide once with your previous pair marked **Last used**. Later launches resume your selected setup. Reopen the guide anytime from **Controllers → Welcome guide**.

Uplink checks the RSI Launcher’s recent LIVE launches to find your installation. **Automatic for these controllers** reads your active Star Citizen profile, including inherited joystick assignments. If it finds bindings it can label on your controllers, you see your own setup. Otherwise it chooses a starting layout for the pair.

| Controllers | Starting layout when the active profile has no mapped controls on these devices |
| --- | --- |
| VKB Gladiator EVO / Omni-Throttle | The installed **VKB Gladiator NXT Premium Dual** game preset. If unavailable, the viewer uses the bundled VKB starter. |
| VIRPIL ALPHA Prime | The bundled VIRPIL starter. Star Citizen LIVE build 4.10.201.48085 has no factory layout for this pair. |
| Thrustmaster T.16000M FCS Space Sim Duo | The installed **Thrustmaster T.16000M Dual** preset. The bundled Duo flight starter is available offline. |
| Logitech / Saitek X56 Rhino HOTAS | The bundled X56 flight starter. The stick handles yaw, pitch and roll. The right throttle lever controls forward and reverse thrust. The throttle ministick handles lateral and vertical strafe. |
| Thrustmaster Sol-R 2 HOSAS Space Sim Duo | The left stick controls strafing and thrust. The right controls yaw and pitch. Roll uses the right twist or the optional Logitech rudder. The outer hats control shields and targeting. |

The top bar identifies the layout you are viewing. HOTAS Uplink starters are example flight bindings created by DeltaWerks. You can explore each setup before you plug in a controller or install the game. To see your own bindings for a nonstandard installation, click **Choose LIVE folder…** and select the folder containing `Data.p4k`.

For the X56, connect both USB devices. Uplink identifies the stick and throttle separately, even when their Star Citizen joystick numbers change. Choose **Throttle** or **Stick** to focus the model. The M1, M2 and S1 switch positions are separate inputs. Use **Input monitor** to check what your driver reports if you use custom modes.

For the **Sol-R 2**, set the [switch under each base](https://ts.thrustmaster.com/download/accessories/Manuals/SOL-R/Sol-R_FlightStick_user-manual_21L.pdf#page=34) to **LEFT HANDED** or **RIGHT HANDED** before connecting USB. Choose **Sol-R 2 HOSAS Duo** and press each trigger in **Input monitor** to check the two sides. The grip rests change sides while the numbered buttons keep their positions. Use **Left** or **Right** to see unassigned switch labels, or click a switch marker directly. Quick view supports both POV and button mappings for the outer hats.

For the T.16000M Duo, set each stick’s underside switch to the hand that uses it. If your game profile lists two sticks with the same name, choose **Identify sticks…** and match each hand to its joystick number in Star Citizen. For live highlighting, choose **Identify left stick** and press its trigger, then repeat on the right. Choose **Save stick assignments**. You can revisit this under **Settings → Thrustmaster sticks**.

Choose **Load game bindings…** beside **Bindings** to open your **Active game profile** or a saved XML. Uplink reads the selected installation’s `USER/Client/0/Controls/Mappings` folder each time you open the picker and shows the newest exports first. If a file is missing, choose **Choose LIVE or Mappings folder…** and point it at the installation you play. You can load profiles with your controllers disconnected. If two T.16000M sticks share a name, match their saved joystick slots to your left and right hands when prompted.

The layout dropdown in the top bar also includes your files, game presets, a blank layout, and HOTAS Uplink starters. Each controller setup remembers your choice. Select **Automatic for these controllers** to resume checking the active game profile first. Opening a layout only previews its bindings.

If the bindings look unfamiliar, open **Profile details** to see which installation and layout Uplink is reading. Choose **View active game profile** to return from a preset or export, or **Choose LIVE folder…** to point Uplink at the installation you fly.

- Switch setups with **Controllers** in the top bar. In **Desk view**, **Left** and **Right** focus on one stick in a dual-stick setup.
- The VIRPIL button numbers follow the left and right **VPC ALPHA Prime** grip diagrams. A custom firmware configuration can report different numbers. Use **Input monitor** to check them.
- The VIRPIL starter shows the **R1-FALCON pedals** on first view. Sliding the pedals controls ship **Roll**. For ground vehicles, the starter suggests **Drive backward** on the left footplate and **Drive forward** on the right. Connect the pedals and identify each footplate under **Settings → Toe brake axes** to include its binding when you save. You can switch the pedals **Off** for a sticks-only starter. Uplink remembers your choice.
- With **Sol-R 2 HOSAS Duo**, switch **Logitech G Pro Flight Rudder Pedals** **On** or **Off** below the 3D view. Uplink shows them automatically when it detects the pedals or finds them in your game layout. Once you choose, Uplink remembers your setting. Select **Pedals** to see each axis. In the starter, sliding the pedals controls **Roll** and the left and right toe brakes control **Drive backward** and **Drive forward**. Switching them off returns starter roll to the right twist. The toggle leaves your game files untouched.
- The viewer opens in **Quick view** on first launch. Each short action label stays pinned beside its control as you rotate the model. Click a label to see its directions, gestures and game contexts. Choose **Edit** beside an input to change it.
- The grip label shows each bound stick axis at normal zoom. When the same axis controls both ship and ground movement, it shows the **Flight** and **Ground** assignments together. Click the axis for its other contexts.
- Point at a control and scroll to zoom there. Hat switches show their hardware names in the desk overview. As you zoom in, the visible five-way hats unfold together. Zoom closer for the eight-way POV hats. On either VIRPIL grip, the ministick, side rocker, thumb hat, and scroll wheel also show each input, including unassigned ones. Click an input to inspect or edit its binding, or zoom out to fold the groups.
- Use the **Quick view** switch to change views. The app remembers your choice the next time it opens. With Quick view off, press or select a control in **All** to see its assignments. **Locate on controller** turns the camera to the selected control.
- **Reference sheet** gives the annotated controller models the full window. Rotate the models or scroll either column of labels. **Flying first** puts cockpit actions at the top of shared controls. **All contexts** uses the profile order. You can open the sheet during an edit and choose **Back to editing** to resume your draft.
- Search for an action, a control name, or a button number. **Binding sheet** shows every assignment, including actions that share a button across game contexts.
- Open **Settings** at the bottom right and drag **Text size** to resize the interface and Quick view labels. The camera holds its position. The app remembers one percentage across displays.
- **Apache Button Box** starts **Off** on the T.16000M Duo desk. Choose **Outside left** or **Outside right**, then **Box** to see it from above. Click a control in **Edit layout** to assign a game action. The box appears as **MFD** in Windows and uses its own Star Citizen joystick slot. If the layout has no MFD entry yet, choose its slot under **Joystick routing**.
- The box starts with buttons numbered left to right across each row. If a press highlights a different control, open **Identify buttons…**, choose the physical control, press it on the MFD, and select **Save button number**. The app remembers the wiring on this PC.
- **SEM module** starts **Off**. Choose **Outside left** or **Outside right** to add the GNX-SEM beside a stick. The app remembers that placement. Choose each lever's detents in **Settings → SEM lever positions**.
- To identify a SEM axis, keep the stick still and move the lever through part of its range. If Uplink reports a stick axis or an unexpected assignment, choose **Capture again** before assigning it.
- Turning a center base wheel selects its throttle control. If your stick reports that wheel on a different axis, open **Settings**, choose **Identify wheel** for that stick, and roll it. The app remembers the reported axis for that side.
- In **Quick view**, zoom in on the SEM mode dial to see positions **1–4** and assign an action to any position. To make B3 or another button send different inputs as you turn the dial, configure the dial as a **Modal Switch** and the button as **ButtonM** in VKBDevCfg.
- Open **Input monitor** to compare the devices Star Citizen saved with the devices Windows sees. Under **Test the SEM mode dial**, press the same button at each position to see the button numbers your controller sends.

## Before you fly

Open the layout you want to use. Check the name at the top of the window. A **starter** shows example bindings. Choose **Load game bindings… → Active game profile** to check what Star Citizen last saved to disk.

- **Preflight** shows connected devices, joystick slots and the six main flight axes. With the game closed, choose **Start input test** and follow the prompts. It checks the inputs Windows reports. If both sticks have the same name, identify their hands in **Settings**.
- **Practice** prompts you to find an action on your own controls. Press the button, pick a control on the model or choose an answer in the panel. **Show me** locates it. You can retry misses or use **Edit drill…** to share a list of actions with a friend. Each pilot sees their own bindings. Practice leaves game files untouched. Close the game before using physical inputs so it won't respond too.
- **Reference sheet → Pinned actions** keeps the bindings you want on a second monitor. Use **Choose actions…** to set your list and **A− / A+** to resize the text. Select a button on a card to see it in 3D. Uplink remembers your choices per controller setup and looks up the buttons again when you change layouts. The 3D view pauses while the cards are on screen.

## Edit and save a layout

1. Choose **Edit layout**. With **Control first**, click or press a physical control, then search for a game action or choose a **Category**. **Browse actions…** opens a larger window with categories alongside the action list. Choose **Use selected action** to return to the editor. With **Action first**, pick the action first, then click or press its destination control.
2. Select a search result, then click **Replace assignment** directly below the results to stage it on an occupied control. On an empty control, click **Assign** or **Add input**. The preview below the button shows the gesture and any assignments the change will clear.
3. To clear a binding on its own, find **Current assignments** below the search area in **Control first** and click **Remove** beside the binding. If the app asks for a joystick slot, choose it under **Joystick routing**. **Undo last** reverses the last staged change.
4. Choose **Save game profile…**, enter a new name, and click **Save new profile**. Uplink writes an XML file to `USER/Client/0/Controls/Mappings`. You can do this while playing. The copy contains the layout you opened plus your edits. Any changes Star Citizen saved after you opened it stay in the active profile.
5. To use the profile now, open **Options → Keybindings → Joystick / HOTAS → Advanced Controls Customization → Control Profiles** in Star Citizen and select it. To use it next time, close the game and choose **Apply for next launch** in Uplink.

Keep Uplink in focus when picking a control with your hardware. If you switch to the game, the editor keeps your selected control and stops any pending input capture.

When editing an existing saved profile, choose **Save changes** to update it. If that file has changed on disk, enter a new name to keep both versions. You can also select a different saved layout and confirm its replacement. Uplink accepts one control profile per XML file.

For a separate file anywhere on your PC, choose **Export XML…** and pick a new filename, such as `Flight & mining (2).xml`. Your draft stays open so you can keep editing or save it to the game folder.

## Apply a preset and switch back

**To bring over just a few actions**, open a saved layout or game preset and choose **What changed?**. Compare **Current on disk** with **Selected layout**. Check the actions you want, choose **Review selected…** and confirm with Star Citizen closed. Each checked action brings over all its joystick assignments for the matched controllers. An **Unassigned** entry in the selected layout clears those assignments. Uplink backs up the current profile before applying changes.

With Star Citizen closed, open the layout picker and select a **Saved layout** or **Game preset**. Desk view previews its bindings. Choose **Apply for next launch**, then **Apply preset**. Once you see **Ready for next launch**, start the game normally. You can also apply a layout you just saved.

Apply matches the selected setup's controllers to the active game profile, including when their joystick slot numbers differ. It replaces bindings for the represented sticks. Apply preserves the active keyboard, mouse, unrelated controllers and joystick calibration. If a device cannot be identified, the app explains which match it needs.

- **Apache Button Box**, **R1-FALCON pedals** and **Logitech G Pro Flight Rudder Pedals** have separate slots. Switch the accessory off to leave its bindings alone. With it on, Apply and **Check active bindings** include assignments in the layout, even if you explicitly removed the last one in Uplink. A sticks-only preset leaves the accessory alone.
- **VKB SEM** can share a joystick slot with a stick. Applying a preset to that stick replaces the shared SEM bindings too, even when the module is hidden.

To switch back, close the game, open the layout picker, and choose **Restore previous bindings…** under **Binding backup**. Choose the backup you want and confirm. Restoring brings back all control settings in that snapshot, including keyboard and mouse settings.

Before Apply or Restore replaces a valid `actionmaps.xml`, Uplink keeps a dated copy in `USER/Client/0/Profiles/default/HOTAS-Uplink-backups` under the selected installation. Restore can reuse a verified copy of the same contents. You can also recover a missing or damaged active profile from an existing backup.

After the game saves its settings, **Check active bindings** compares your named layout with the active bindings on disk. [RSI profile import guide](https://support.robertsspaceindustries.com/hc/en-us/articles/360000183328-Create-export-and-import-custom-profiles)
