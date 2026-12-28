# Typo Bouncer components

These MIT-licensed sources come from Adam Daghmah’s Typo Bouncer at revision 47e0bced74a593e86d3571a290266d7ca5355fcd. The combined Mac app builds the selected BouncerCore sources as a static library. The App directory contains the Apple model, capture, insertion, review and shortcut code. CorrectionStatus.swift contains the status enum from App/UI/CorrectionStatusPresenter.swift.

This copy includes local changes to check the focused field during capture and insertion, keep temporary clipboard data on the Mac and skip sensitive clipboard contents.

The standalone app and its updater are independent. The Logios provider adapter and model choice live in the Unified directory outside this copy. Ship the included LICENSE with every combined build.
