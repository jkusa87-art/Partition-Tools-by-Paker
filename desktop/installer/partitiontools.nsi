; Instalator „Partition Tools by Paker” – NSIS 3, kodowanie UTF-8
Unicode true
ManifestDPIAware true
!define APPNAME "Partition Tools by Paker"
!define EXE "Partition Tools by Paker.exe"
!ifndef VERSION
  !define VERSION "0.1.0"
!endif
!ifndef SRCDIR
  !define SRCDIR "dist\win-unpacked"
!endif
!define UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\PakerPartitionTools"

Name "${APPNAME}"
OutFile "PartitionTools-Setup-${VERSION}.exe"
InstallDir "$PROGRAMFILES64\Partition Tools by Paker"
InstallDirRegKey HKLM "${UNINSTKEY}" "InstallLocation"
RequestExecutionLevel admin
SetCompressor /SOLID lzma
SetCompressorDictSize 64
BrandingText "${APPNAME} ${VERSION}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${APPNAME}"
VIAddVersionKey "FileDescription" "Instalator ${APPNAME}"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Copyright © 2026 PakerSoft (pakersoft.com) – licencja GPL v3"
VIAddVersionKey "CompanyName" "Paker"

!include "MUI2.nsh"
!include "x64.nsh"
!include "FileFunc.nsh"
!include "LogicLib.nsh"
!include "nsDialogs.nsh"
!include "skroty.nsh"
!include "wznowienie.nsh"

!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_WELCOMEFINISHPAGE_BITMAP "welcome.bmp"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "welcome.bmp"
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_RIGHT
!define MUI_HEADERIMAGE_BITMAP "header.bmp"
!define MUI_ABORTWARNING
!define MUI_LANGDLL_REGISTRY_ROOT "HKLM"
!define MUI_LANGDLL_REGISTRY_KEY "Software\Paker\PartitionTools"
!define MUI_LANGDLL_REGISTRY_VALUENAME "InstallerLanguage"

!define MUI_WELCOMEPAGE_TITLE "$(T_WELCOME)"
!define MUI_WELCOMEPAGE_TEXT "$(T_WELCOME_TEXT)"

!define MUI_PAGE_CUSTOMFUNCTION_SHOW WelcomeAnimShow
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE WelcomeAnimLeave
!insertmacro MUI_PAGE_WELCOME
Page custom LangPageShow LangPageLeave

; ───── animowany ekran powitalny (4 klatki, kolejność tam i z powrotem) ─────
Var AnimIdx
Var AnimImg
Function WelcomeAnimShow
  InitPluginsDir
  File "/oname=$PLUGINSDIR\wa1.bmp" "welcome-1.bmp"
  File "/oname=$PLUGINSDIR\wa2.bmp" "welcome-2.bmp"
  File "/oname=$PLUGINSDIR\wa3.bmp" "welcome-3.bmp"
  File "/oname=$PLUGINSDIR\wa4.bmp" "welcome-4.bmp"
  StrCpy $AnimIdx 0
  StrCpy $AnimImg ""
  ${NSD_CreateTimer} WelcomeAnimTick 200
FunctionEnd
Function WelcomeAnimTick
  Push $0
  IntOp $AnimIdx $AnimIdx + 1
  ${If} $AnimIdx >= 6
    StrCpy $AnimIdx 0
  ${EndIf}
  ${If} $AnimIdx > 3
    IntOp $0 7 - $AnimIdx
  ${Else}
    IntOp $0 $AnimIdx + 1
  ${EndIf}
  ${If} $AnimImg != ""
    ${NSD_FreeImage} $AnimImg
  ${EndIf}
  ${NSD_SetStretchedImage} $mui.WelcomePage.Image "$PLUGINSDIR\wa$0.bmp" $AnimImg
  Pop $0
FunctionEnd
Function WelcomeAnimLeave
  ${NSD_KillTimer} WelcomeAnimTick
FunctionEnd

!insertmacro MUI_PAGE_LICENSE "license.txt"
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES

!define MUI_FINISHPAGE_TITLE "$(T_FINISH)"
!define MUI_FINISHPAGE_TEXT "$(T_FINISH_TEXT)"
!define MUI_FINISHPAGE_RUN ""
!define MUI_FINISHPAGE_RUN_TEXT "$(T_RUN)"
!define MUI_FINISHPAGE_RUN_FUNCTION RunApp
!define MUI_PAGE_CUSTOMFUNCTION_SHOW FinishImgShow
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "Polish"
!insertmacro MUI_LANGUAGE "German"
!insertmacro MUI_LANGUAGE "French"
!insertmacro MUI_LANGUAGE "Spanish"
!insertmacro MUI_LANGUAGE "Italian"
!insertmacro MUI_LANGUAGE "PortugueseBR"
!insertmacro MUI_LANGUAGE "Dutch"
!insertmacro MUI_LANGUAGE "Czech"
!insertmacro MUI_LANGUAGE "Slovak"
!insertmacro MUI_LANGUAGE "Ukrainian"
!insertmacro MUI_LANGUAGE "Russian"
!insertmacro MUI_LANGUAGE "Turkish"
!insertmacro MUI_LANGUAGE "SimpChinese"
!include "langpage.nsh"
!insertmacro MUI_RESERVEFILE_LANGDLL

LangString T_WELCOME ${LANG_POLISH} "Partition Tools by Paker"
LangString T_WELCOME ${LANG_ENGLISH} "Partition Tools by Paker"
LangString T_WELCOME_TEXT ${LANG_POLISH} "Darmowy program do partycji z rodziny Paker – bez konta.$\r$\n$\r$\nTworzenie, usuwanie, formatowanie, litery i zmiana rozmiaru partycji. Zmiany trafiają najpierw do kolejki.$\r$\n$\r$\nKliknij Dalej, aby kontynuować."
LangString T_WELCOME_TEXT ${LANG_ENGLISH} "A free partition tool from the Paker family – no account needed.$\r$\n$\r$\nCreate, delete, format, change letters and resize partitions. Changes are queued first.$\r$\n$\r$\nClick Next to continue."
LangString T_FINISH ${LANG_POLISH} "Gotowe"
LangString T_FINISH ${LANG_ENGLISH} "Done"
LangString T_FINISH_TEXT ${LANG_POLISH} "Partition Tools by Paker jest zainstalowany.$\r$\n$\r$\nProgram niczego nie wysyła z Twojego komputera. Przy uruchomieniu Windows zapyta o zgodę administratora – bez niej nie da się odczytać partycji."
LangString T_FINISH_TEXT ${LANG_ENGLISH} "Partition Tools by Paker is installed.$\r$\n$\r$\nThe program sends nothing from your computer. Windows asks for administrator consent at start – it is needed to read partitions."
LangString T_RUN ${LANG_POLISH} "Uruchom Partition Tools by Paker"
LangString T_RUN ${LANG_ENGLISH} "Run Partition Tools by Paker"
LangString M_X64 ${LANG_POLISH} "Ten program wymaga 64-bitowego Windows 10 lub 11."
LangString M_X64 ${LANG_ENGLISH} "This program requires 64-bit Windows 10 or 11."
LangString M_SHORTCUT ${LANG_POLISH} "Twoje dyski jak na dłoni"
LangString M_SHORTCUT ${LANG_ENGLISH} "Your drives at a glance"
LangString T_WELCOME ${LANG_GERMAN} "Partitionstools by Paker"
LangString T_WELCOME_TEXT ${LANG_GERMAN} "Übersicht der Laufwerke und Partitionen sowie Erstellen, Löschen, Formatieren, Laufwerksbuchstaben, Größe ändern und MBR/GPT-Umwandlung. Änderungen warten in einer Warteschlange, bis Sie sie anwenden.$\r$\n$\r$\nKlicken Sie auf Weiter."
LangString T_FINISH ${LANG_GERMAN} "Fertig"
LangString T_FINISH_TEXT ${LANG_GERMAN} "Partitionstools by Paker wurde installiert.$\r$\n$\r$\nDas Programm sendet nichts von Ihrem Computer. Windows fragt beim Start nach der Administratorzustimmung – sie wird benötigt, um die Partitionen zu lesen."
LangString T_RUN ${LANG_GERMAN} "Partitionstools by Paker starten"
LangString M_X64 ${LANG_GERMAN} "Dieses Programm benötigt Windows 10 oder 11 (64 Bit)."
LangString M_SHORTCUT ${LANG_GERMAN} "Ihre Laufwerke auf einen Blick"
LangString T_WELCOME ${LANG_FRENCH} "Outils de partition by Paker"
LangString T_WELCOME_TEXT ${LANG_FRENCH} "Carte des disques et partitions, plus création, suppression, formatage, lettres de lecteur, redimensionnement et conversion MBR/GPT. Les modifications attendent dans une file jusqu’à ce que vous les appliquiez.$\r$\n$\r$\nCliquez sur Suivant pour continuer."
LangString T_FINISH ${LANG_FRENCH} "Terminé"
LangString T_FINISH_TEXT ${LANG_FRENCH} "Outils de partition by Paker est installé.$\r$\n$\r$\nLe programme n’envoie rien depuis votre ordinateur. Windows demande l’autorisation administrateur au démarrage – elle est nécessaire pour lire les partitions."
LangString T_RUN ${LANG_FRENCH} "Lancer Outils de partition by Paker"
LangString M_X64 ${LANG_FRENCH} "Ce programme nécessite Windows 10 ou 11 en 64 bits."
LangString M_SHORTCUT ${LANG_FRENCH} "Vos disques en un coup d’œil"
LangString T_WELCOME ${LANG_SPANISH} "Herramientas de particiones by Paker"
LangString T_WELCOME_TEXT ${LANG_SPANISH} "Mapa de discos y particiones, además de crear, eliminar, formatear, letras de unidad, cambiar tamaño y convertir MBR/GPT. Los cambios esperan en una cola hasta que los aplicas.$\r$\n$\r$\nHaz clic en Siguiente para continuar."
LangString T_FINISH ${LANG_SPANISH} "Listo"
LangString T_FINISH_TEXT ${LANG_SPANISH} "Herramientas de particiones by Paker está instalado.$\r$\n$\r$\nEl programa no envía nada desde tu equipo. Windows pide permiso de administrador al iniciar: es necesario para leer las particiones."
LangString T_RUN ${LANG_SPANISH} "Ejecutar Herramientas de particiones by Paker"
LangString M_X64 ${LANG_SPANISH} "Este programa requiere Windows 10 u 11 de 64 bits."
LangString M_SHORTCUT ${LANG_SPANISH} "Tus discos de un vistazo"
LangString T_WELCOME ${LANG_ITALIAN} "Strumenti partizioni by Paker"
LangString T_WELCOME_TEXT ${LANG_ITALIAN} "Mappa di dischi e partizioni, più creazione, eliminazione, formattazione, lettere di unità, ridimensionamento e conversione MBR/GPT. Le modifiche restano in coda finché non le applichi.$\r$\n$\r$\nFai clic su Avanti per continuare."
LangString T_FINISH ${LANG_ITALIAN} "Fine"
LangString T_FINISH_TEXT ${LANG_ITALIAN} "Strumenti partizioni by Paker è installato.$\r$\n$\r$\nIl programma non invia nulla dal computer. All’avvio Windows chiede il consenso dell’amministratore: serve per leggere le partizioni."
LangString T_RUN ${LANG_ITALIAN} "Avvia Strumenti partizioni by Paker"
LangString M_X64 ${LANG_ITALIAN} "Questo programma richiede Windows 10 o 11 a 64 bit."
LangString M_SHORTCUT ${LANG_ITALIAN} "I tuoi dischi a colpo d’occhio"
LangString T_WELCOME ${LANG_PORTUGUESEBR} "Ferramentas de partição by Paker"
LangString T_WELCOME_TEXT ${LANG_PORTUGUESEBR} "Mapa de discos e partições, além de criar, excluir, formatar, letras de unidade, redimensionar e converter MBR/GPT. As alterações ficam numa fila até você aplicá-las.$\r$\n$\r$\nClique em Avançar para continuar."
LangString T_FINISH ${LANG_PORTUGUESEBR} "Concluído"
LangString T_FINISH_TEXT ${LANG_PORTUGUESEBR} "Ferramentas de partição by Paker foi instalado.$\r$\n$\r$\nO programa não envia nada do seu computador. O Windows pede consentimento de administrador ao iniciar – ele é necessário para ler as partições."
LangString T_RUN ${LANG_PORTUGUESEBR} "Executar Ferramentas de partição by Paker"
LangString M_X64 ${LANG_PORTUGUESEBR} "Este programa requer Windows 10 ou 11 de 64 bits."
LangString M_SHORTCUT ${LANG_PORTUGUESEBR} "Seus discos num relance"
LangString T_WELCOME ${LANG_DUTCH} "Partitiehulpmiddelen by Paker"
LangString T_WELCOME_TEXT ${LANG_DUTCH} "Overzicht van schijven en partities, plus aanmaken, verwijderen, formatteren, stationsletters, grootte wijzigen en MBR/GPT-conversie. Wijzigingen wachten in een wachtrij tot je ze toepast.$\r$\n$\r$\nKlik op Volgende om door te gaan."
LangString T_FINISH ${LANG_DUTCH} "Klaar"
LangString T_FINISH_TEXT ${LANG_DUTCH} "Partitiehulpmiddelen by Paker is geïnstalleerd.$\r$\n$\r$\nHet programma verzendt niets van uw computer. Windows vraagt bij het starten om beheerderstoestemming – die is nodig om de partities te lezen."
LangString T_RUN ${LANG_DUTCH} "Partitiehulpmiddelen by Paker starten"
LangString M_X64 ${LANG_DUTCH} "Dit programma vereist 64-bits Windows 10 of 11."
LangString M_SHORTCUT ${LANG_DUTCH} "Je schijven in één oogopslag"
LangString T_WELCOME ${LANG_CZECH} "Nástroje oddílů by Paker"
LangString T_WELCOME_TEXT ${LANG_CZECH} "Mapa disků a oddílů a také vytváření, mazání, formátování, písmena jednotek, změna velikosti a převod MBR/GPT. Změny čekají ve frontě, dokud je nepoužijete.$\r$\n$\r$\nPokračujte tlačítkem Další."
LangString T_FINISH ${LANG_CZECH} "Hotovo"
LangString T_FINISH_TEXT ${LANG_CZECH} "Nástroje oddílů by Paker je nainstalován.$\r$\n$\r$\nProgram z vašeho počítače nic neodesílá. Windows se při spuštění zeptá na souhlas správce – je potřeba ke čtení oddílů."
LangString T_RUN ${LANG_CZECH} "Spustit Nástroje oddílů by Paker"
LangString M_X64 ${LANG_CZECH} "Tento program vyžaduje 64bitový Windows 10 nebo 11."
LangString M_SHORTCUT ${LANG_CZECH} "Vaše disky na první pohled"
LangString T_WELCOME ${LANG_SLOVAK} "Nástroje oddielov by Paker"
LangString T_WELCOME_TEXT ${LANG_SLOVAK} "Mapa diskov a oddielov a tiež vytváranie, mazanie, formátovanie, písmená jednotiek, zmena veľkosti a prevod MBR/GPT. Zmeny čakajú v rade, kým ich nepoužijete.$\r$\n$\r$\nPokračujte tlačidlom Ďalej."
LangString T_FINISH ${LANG_SLOVAK} "Hotovo"
LangString T_FINISH_TEXT ${LANG_SLOVAK} "Nástroje oddielov by Paker je nainštalovaný.$\r$\n$\r$\nProgram z vášho počítača nič neodosiela. Windows sa pri spustení opýta na súhlas správcu – je potrebný na čítanie oddielov."
LangString T_RUN ${LANG_SLOVAK} "Spustiť Nástroje oddielov by Paker"
LangString M_X64 ${LANG_SLOVAK} "Tento program vyžaduje 64-bitový Windows 10 alebo 11."
LangString M_SHORTCUT ${LANG_SLOVAK} "Vaše disky na prvý pohľad"
LangString T_WELCOME ${LANG_UKRAINIAN} "Інструменти розділів by Paker"
LangString T_WELCOME_TEXT ${LANG_UKRAINIAN} "Мапа дисків і розділів, а також створення, видалення, форматування, літери дисків, зміна розміру й перетворення MBR/GPT. Зміни чекають у черзі, доки ви їх не застосуєте.$\r$\n$\r$\nНатисніть «Далі», щоб продовжити."
LangString T_FINISH ${LANG_UKRAINIAN} "Готово"
LangString T_FINISH_TEXT ${LANG_UKRAINIAN} "Інструменти розділів by Paker встановлено.$\r$\n$\r$\nПрограма нічого не надсилає з вашого комп’ютера. Windows під час запуску запитує згоду адміністратора – вона потрібна, щоб зчитувати розділи."
LangString T_RUN ${LANG_UKRAINIAN} "Запустити Інструменти розділів by Paker"
LangString M_X64 ${LANG_UKRAINIAN} "Для програми потрібна 64-бітна Windows 10 або 11."
LangString M_SHORTCUT ${LANG_UKRAINIAN} "Ваші диски з першого погляду"
LangString T_WELCOME ${LANG_RUSSIAN} "Инструменты разделов by Paker"
LangString T_WELCOME_TEXT ${LANG_RUSSIAN} "Карта дисков и разделов, а также создание, удаление, форматирование, буквы дисков, изменение размера и преобразование MBR/GPT. Изменения ждут в очереди, пока вы их не примените.$\r$\n$\r$\nНажмите «Далее», чтобы продолжить."
LangString T_FINISH ${LANG_RUSSIAN} "Готово"
LangString T_FINISH_TEXT ${LANG_RUSSIAN} "Инструменты разделов by Paker установлен.$\r$\n$\r$\nПрограмма ничего не отправляет с вашего компьютера. При запуске Windows запрашивает согласие администратора – оно нужно, чтобы считывать разделы."
LangString T_RUN ${LANG_RUSSIAN} "Запустить Инструменты разделов by Paker"
LangString M_X64 ${LANG_RUSSIAN} "Для программы нужна 64-разрядная Windows 10 или 11."
LangString M_SHORTCUT ${LANG_RUSSIAN} "Ваши диски с первого взгляда"
LangString T_WELCOME ${LANG_TURKISH} "Bölüm Araçları by Paker"
LangString T_WELCOME_TEXT ${LANG_TURKISH} "Disk ve bölüm haritası; ayrıca oluşturma, silme, biçimlendirme, sürücü harfleri, yeniden boyutlandırma ve MBR/GPT dönüştürme. Değişiklikler siz uygulayana kadar kuyrukta bekler.$\r$\n$\r$\nDevam etmek için İleri’ye tıklayın."
LangString T_FINISH ${LANG_TURKISH} "Bitti"
LangString T_FINISH_TEXT ${LANG_TURKISH} "Bölüm Araçları by Paker kuruldu.$\r$\n$\r$\nProgram bilgisayarınızdan hiçbir şey göndermez. Windows başlangıçta yönetici onayı ister – bölümleri okumak için gereklidir."
LangString T_RUN ${LANG_TURKISH} "Bölüm Araçları by Paker uygulamasını çalıştır"
LangString M_X64 ${LANG_TURKISH} "Bu program 64 bit Windows 10 veya 11 gerektirir."
LangString M_SHORTCUT ${LANG_TURKISH} "Diskleriniz bir bakışta"
LangString T_WELCOME ${LANG_SIMPCHINESE} "分区工具 by Paker"
LangString T_WELCOME_TEXT ${LANG_SIMPCHINESE} "磁盘和分区一览图,并可创建、删除、格式化分区、分配盘符、调整大小及 MBR/GPT 转换。更改会先进入队列,应用后才执行。$\r$\n$\r$\n点击“下一步”继续。"
LangString T_FINISH ${LANG_SIMPCHINESE} "完成"
LangString T_FINISH_TEXT ${LANG_SIMPCHINESE} "分区工具 by Paker 已安装。$\r$\n$\r$\n本程序不会从您的电脑发送任何内容。Windows 启动时会请求管理员授权，读取分区需要它。"
LangString T_RUN ${LANG_SIMPCHINESE} "运行 分区工具 by Paker"
LangString M_X64 ${LANG_SIMPCHINESE} "本程序需要 64 位 Windows 10 或 11。"
LangString M_SHORTCUT ${LANG_SIMPCHINESE} "磁盘一目了然"

; Program wymaga administratora, a instalator już go ma – uruchamiamy bez drugiego pytania o zgodę.
Function RunApp
  Exec '"$INSTDIR\${EXE}"'
FunctionEnd

Var FinImg
Function FinishImgShow
  InitPluginsDir
  File "/oname=$PLUGINSDIR\fin.bmp" "welcome.bmp"
  ${NSD_SetStretchedImage} $mui.FinishPage.Image "$PLUGINSDIR\fin.bmp" $FinImg
FunctionEnd

Section "Program" SecMain
  SectionIn RO
  SetShellVarContext all
  ; zamknij działającą wersję (aktualizacja)
  !insertmacro PakerZapiszPrace "Partition Tools by Paker"
  nsExec::Exec 'taskkill /im "${EXE}" /f'
  Sleep 400
  ; folder instalacji zawsze kończy się na „Partition Tools by Paker” – odinstalowanie nie usunie cudzych plików
  ${GetFileName} "$INSTDIR" $0
  ${If} $0 != "Partition Tools by Paker"
    StrCpy $INSTDIR "$INSTDIR\Partition Tools by Paker"
  ${EndIf}
  SetOutPath "$INSTDIR"
  ; stary interfejs usuwany, by nie zostały nieużywane pliki po aktualizacji
  Delete "$INSTDIR\Uninstall Partition Tools by Paker.exe"
  Delete "$DESKTOP\Partition Tools by Paker.lnk"
  File /r /x "*.pdb" "${SRCDIR}\*.*"
  File "license.txt"
  WriteUninstaller "$INSTDIR\Odinstaluj.exe"

  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\App Paths\${EXE}" "" "$INSTDIR\${EXE}"
  CreateShortCut "$SMPROGRAMS\Partition Tools by Paker.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\${EXE}" 0 SW_SHOWNORMAL "" "$(M_SHORTCUT)"

  WriteRegStr HKLM "${UNINSTKEY}" "DisplayName" "${APPNAME}"
  WriteRegStr HKLM "${UNINSTKEY}" "DisplayIcon" "$INSTDIR\${EXE},0"
  WriteRegStr HKLM "${UNINSTKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKLM "${UNINSTKEY}" "Publisher" "pakersoft.com"
  WriteRegStr HKLM "${UNINSTKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKLM "${UNINSTKEY}" "UninstallString" '"$INSTDIR\Odinstaluj.exe"'
  WriteRegStr HKLM "${UNINSTKEY}" "QuietUninstallString" '"$INSTDIR\Odinstaluj.exe" /S'
  WriteRegDWORD HKLM "${UNINSTKEY}" "NoModify" 1
  WriteRegDWORD HKLM "${UNINSTKEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  WriteRegDWORD HKLM "${UNINSTKEY}" "EstimatedSize" "$0"

  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
SectionEnd

; po cichej aktualizacji z programu (/S /RUN) – uruchom nową wersję
Function .onInstSuccess
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/RUN" $R1
  ${IfNot} ${Errors}
    Exec '"$INSTDIR\${EXE}"'
  ${EndIf}
FunctionEnd

Function .onInit
  Call LangParse
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "$(M_X64)"
    Abort
  ${EndIf}
  SetRegView 64
FunctionEnd

Function un.onInit
  !insertmacro MUI_UNGETLANGUAGE
  SetRegView 64
FunctionEnd

Section "Uninstall"
  SetShellVarContext all
  nsExec::Exec 'taskkill /im "${EXE}" /f'
  Sleep 300
  DeleteRegKey HKLM "Software\Microsoft\Windows\CurrentVersion\App Paths\${EXE}"
  DeleteRegKey HKLM "Software\Paker\PartitionTools"
  !insertmacro PakerUsunSkroty "$INSTDIR\${EXE}" all
  Delete "$SMPROGRAMS\Partition Tools by Paker.lnk"
  ${un.GetFileName} "$INSTDIR" $0
  ${If} $0 == "Partition Tools by Paker"
    RMDir /r "$INSTDIR"
  ${Else}
    Delete "$INSTDIR\${EXE}"
    Delete "$INSTDIR\Odinstaluj.exe"
    RMDir "$INSTDIR"
  ${EndIf}
  DeleteRegKey HKLM "${UNINSTKEY}"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
SectionEnd
