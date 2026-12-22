import SwiftUI

/// The two halves of the Code tab.
enum CodeSection: String, Hashable, CaseIterable {
    case threads, usage
    var title: String { self == .threads ? "Threads" : "Usage" }
}

/// Every screen that can be pushed onto a tab's stack. Home pushes the same
/// screens the other tabs show, so a card leads to its detail in place.
enum Route: Hashable {
    case mail(String)
    case inbox
    case code(CodeSection)
    case machines
    case machine(String)
    case thread(String)
}

extension View {
    /// Registers every pushed screen on this stack.
    func routes() -> some View {
        navigationDestination(for: Route.self) { route in
            switch route {
            case .mail(let id): MailReader(id: id)
            case .inbox: MailContent()
            case .code(let section): CodeContent(initial: section)
            case .machines: MachinesContent()
            case .machine(let id): MachineDetail(id: id)
            case .thread(let id): ThreadDetail(id: id)
            }
        }
    }
}

extension AppStore {
    /// Go to a tab at its top level, the way tapping it in the tab bar does.
    /// Home's links to whole sections use this; details still push in place.
    func open(_ target: AppTab) {
        switch target {
        case .home: homePath = []
        case .mail: mailPath = []
        case .code: codePath = []
        case .machines: machinesPath = []
        case .hermes: break
        }
        tab = target
    }

    func openMail(_ section: MailTab) {
        mailTab = section
        projectFilter = nil
        open(.mail)
    }

    func openCode(_ section: CodeSection) {
        codeSection = section
        open(.code)
    }

    /// Push a screen on the stack of the tab that is showing.
    func push(_ route: Route) {
        switch tab {
        case .home: homePath.append(route)
        case .mail: mailPath.append(route)
        case .code: codePath.append(route)
        case .machines: machinesPath.append(route)
        case .hermes:
            tab = .home
            homePath.append(route)
        }
    }

    /// A closed mail leaves every stack it was open on.
    func pop(mail id: String) {
        homePath.removeAll { $0 == .mail(id) }
        mailPath.removeAll { $0 == .mail(id) }
    }
}
