WebCleave for Linux
===================

WebCleave is a small, fully offline image converter (WebP, PNG, JPG).
Project page: https://github.com/Makai-Maetani/WebCleave

You have two ways to install it. Pick ONE.


OPTION 1: the .deb file  (recommended on Ubuntu, Debian, Linux Mint, Pop!_OS)
-----------------------------------------------------------------------------
This is the lightweight version: about 4 MB to download and about 8 MB on
disk. It uses the web engine your system already has instead of carrying its
own, so it is roughly 20 times smaller to download than the AppImage.

  Install (from the folder where you saved the file):

      sudo apt install ./WebCleave-VERSION-linux-x64.deb

  The "./" at the start matters: it tells apt to use the file in this folder.
  If you prefer a window, right-click the file and choose
  Open With > Software Install (the name varies by system).

  Afterwards WebCleave appears in your app menu.

  Uninstall:  open WebCleave > Settings > Uninstall,
              or run:  sudo apt remove web-cleave
              (the package name is "web-cleave", with a hyphen).
  Tidy up unused libraries afterwards, if you like:  sudo apt autoremove
  (read the list it shows before confirming).

  Update: download the newer .deb and run the same install command.


OPTION 2: the .AppImage  (any Linux distribution)
-------------------------------------------------
A single file that carries everything it needs, so it works on most systems
without installing anything. The price is size: about 79 MB.

  1. Make it executable, once:

         chmod +x WebCleave-VERSION-linux-x64.AppImage

     (or right-click the file > Properties > Permissions >
      "Allow executing file as program")

  2. Run it:

         ./WebCleave-VERSION-linux-x64.AppImage

     or just double-click it.

  If it does not start, you probably need FUSE 2:

         sudo apt install libfuse2          (Ubuntu 22.04 and similar)
         sudo apt install libfuse2t64       (Ubuntu 24.04)

  Or skip FUSE and run it with:

         ./WebCleave-VERSION-linux-x64.AppImage --appimage-extract-and-run

  If the window is blank or you see graphics errors, try starting it from a
  terminal like this:

         WEBKIT_DISABLE_DMABUF_RENDERER=1 ./WebCleave-VERSION-linux-x64.AppImage

  AppImages do not add themselves to the app menu. Keep the file wherever you
  like (for example ~/Applications).

  Uninstall:  open WebCleave > Settings > Uninstall (it deletes the file),
              or simply delete the .AppImage file yourself.


YOUR SETTINGS
-------------
WebCleave keeps its settings in ~/.config/dev.webcleave.converter/ and any
downloaded formats in ~/.local/share/dev.webcleave.converter/. Uninstalling
leaves them in place unless you tick "Also delete my settings" in
Settings > Uninstall. You can delete those folders by hand at any time.

Which one should I pick?
------------------------
On Ubuntu or Debian: the .deb. Anywhere else, or if you would rather not
install anything: the AppImage.
