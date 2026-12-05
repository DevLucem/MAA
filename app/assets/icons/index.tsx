import type { CSSProperties } from "react";
import boardSvg from "./board.svg";
import botSvg from "./bot.svg";
import calendarSvg from "./calendar.svg";
import chartSvg from "./chart.svg";
import checkCircleSvg from "./check-circle.svg";
import chevronRightSvg from "./chevron-right.svg";
import chevronsRightSvg from "./chevrons-right.svg";
import clockSvg from "./clock.svg";
import copySvg from "./copy.svg";
import databaseSvg from "./database.svg";
import documentSvg from "./document.svg";
import downloadSvg from "./download.svg";
import editSvg from "./edit.svg";
import ellipsisSvg from "./ellipsis.svg";
import externalLinkSvg from "./external-link.svg";
import filterSvg from "./filter.svg";
import flagSvg from "./flag.svg";
import gallerySvg from "./gallery.svg";
import gripSvg from "./grip.svg";
import fullWidthSvg from "./full-width.svg";
import hashSvg from "./hash.svg";
import imageSvg from "./image.svg";
import inboxSvg from "./inbox.svg";
import linkSvg from "./link.svg";
import listSvg from "./list.svg";
import lockSvg from "./lock.svg";
import maximizeSvg from "./maximize.svg";
import menuSvg from "./menu.svg";
import minimizeSvg from "./minimize.svg";
import monitorSvg from "./monitor.svg";
import moonSvg from "./moon.svg";
import panelRightSvg from "./panel-right.svg";
import paperclipSvg from "./paperclip.svg";
import plusSvg from "./plus.svg";
import repeatSvg from "./repeat.svg";
import restoreSvg from "./restore.svg";
import searchSvg from "./search.svg";
import sendSvg from "./send.svg";
import settingsSvg from "./settings.svg";
import shareSvg from "./share.svg";
import smileSvg from "./smile.svg";
import sortSvg from "./sort.svg";
import starSolidSvg from "./star-solid.svg";
import starSvg from "./star.svg";
import stopSvg from "./stop.svg";
import subtasksSvg from "./subtasks.svg";
import sunSvg from "./sun.svg";
import syncSvg from "./sync.svg";
import tableSvg from "./table.svg";
import tagSvg from "./tag.svg";
import timelineSvg from "./timeline.svg";
import trashSvg from "./trash.svg";
import unlinkSvg from "./unlink.svg";
import uploadSvg from "./upload.svg";
import walletSvg from "./wallet.svg";
import xSvg from "./x.svg";

function assetUrl(asset: string | { src: string }): string {
  return typeof asset === "string" ? asset : asset.src;
}

const ICONS = {
  board: assetUrl(boardSvg),
  bot: assetUrl(botSvg),
  calendar: assetUrl(calendarSvg),
  chart: assetUrl(chartSvg),
  "check-circle": assetUrl(checkCircleSvg),
  "chevron-right": assetUrl(chevronRightSvg),
  "chevrons-right": assetUrl(chevronsRightSvg),
  clock: assetUrl(clockSvg),
  copy: assetUrl(copySvg),
  database: assetUrl(databaseSvg),
  document: assetUrl(documentSvg),
  download: assetUrl(downloadSvg),
  edit: assetUrl(editSvg),
  ellipsis: assetUrl(ellipsisSvg),
  "external-link": assetUrl(externalLinkSvg),
  filter: assetUrl(filterSvg),
  flag: assetUrl(flagSvg),
  "full-width": assetUrl(fullWidthSvg),
  gallery: assetUrl(gallerySvg),
  grip: assetUrl(gripSvg),
  hash: assetUrl(hashSvg),
  image: assetUrl(imageSvg),
  inbox: assetUrl(inboxSvg),
  link: assetUrl(linkSvg),
  list: assetUrl(listSvg),
  lock: assetUrl(lockSvg),
  maximize: assetUrl(maximizeSvg),
  menu: assetUrl(menuSvg),
  minimize: assetUrl(minimizeSvg),
  monitor: assetUrl(monitorSvg),
  moon: assetUrl(moonSvg),
  "panel-right": assetUrl(panelRightSvg),
  paperclip: assetUrl(paperclipSvg),
  plus: assetUrl(plusSvg),
  repeat: assetUrl(repeatSvg),
  restore: assetUrl(restoreSvg),
  search: assetUrl(searchSvg),
  send: assetUrl(sendSvg),
  settings: assetUrl(settingsSvg),
  share: assetUrl(shareSvg),
  smile: assetUrl(smileSvg),
  sort: assetUrl(sortSvg),
  star: assetUrl(starSvg),
  "star-solid": assetUrl(starSolidSvg),
  stop: assetUrl(stopSvg),
  subtasks: assetUrl(subtasksSvg),
  sun: assetUrl(sunSvg),
  sync: assetUrl(syncSvg),
  table: assetUrl(tableSvg),
  tag: assetUrl(tagSvg),
  timeline: assetUrl(timelineSvg),
  trash: assetUrl(trashSvg),
  unlink: assetUrl(unlinkSvg),
  upload: assetUrl(uploadSvg),
  wallet: assetUrl(walletSvg),
  x: assetUrl(xSvg),
} as const;

export type IconName = keyof typeof ICONS;

/** Renders a mask-based themeable icon from app/assets/icons. */
export function Icon({
  name,
  className = "size-5",
  label,
}: {
  name: IconName;
  className?: string;
  label?: string;
}) {
  return (
    <span
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={`icon ${className}`}
      style={{ "--icon": `url("${ICONS[name]}")` } as CSSProperties}
    />
  );
}
