const covers = ['番茄炒蛋','青椒土豆丝','可乐鸡翅','葱油拌面','肉夹馍','九转大肠','韭菜炒鸡蛋','蛋挞','麻辣烫','堡','凉皮','煎饼果子','西瓜炒肉']

export function coverPosition(title: string) {
  const match = covers.findIndex(name => title.includes(name))
  const tile = match < 0 ? 13 + title.length % 3 : match
  return ((tile % 4) * 100 / 3) + '% ' + (Math.floor(tile / 4) * 100 / 3) + '%'
}
