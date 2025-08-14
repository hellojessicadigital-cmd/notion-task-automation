import { Client } from "@notionhq/client";

export default async function handler(req, res) {
  const notion = new Client({ auth: process.env.NOTION_API_KEY });

  const { action, taskId, databaseId } = req.body;

  if (!["start", "pause", "end"].includes(action)) {
    return res.status(400).json({ error: 'Action must be "start", "pause", or "end"' });
  }

  try {
    const task = await notion.pages.retrieve({ page_id: taskId });
    const taskName = task.properties.Name.title[0]?.text.content || "Untitled";

    const groupQuery = await notion.databases.query({
      database_id: process.env.TASK_GROUPS_DB_ID,
      filter: {
        property: "Name",
        title: { equals: taskName },
      },
    });

    let groupId = null;
    if (groupQuery.results.length > 0) {
      groupId = groupQuery.results[0].id;
    } else {
      const newGroup = await notion.pages.create({
        parent: { database_id: process.env.TASK_GROUPS_DB_ID },
        properties: {
          Name: { title: [{ text: { content: taskName } }] },
        },
      });
      groupId = newGroup.id;
    }

    await notion.pages.update({
      page_id: taskId,
      properties: {
        "Task Group ID": { relation: [{ id: groupId }] },
      },
    });

    const allTasks = await notion.databases.query({
      database_id: databaseId,
      filter: {
        property: "Name",
        title: { contains: taskName },
      },
    });

    const statusMap = {
      start: "In Progress",
      pause: "Waiting",
      end: "Done",
    };

    const newStatus = statusMap[action];

    const updates = allTasks.results.map(async (page) => {
      return notion.pages.update({
        page_id: page.id,
        properties: {
          Status: { select: { name: newStatus } },
          "Task Group ID": { relation: [{ id: groupId }] },
        },
      });
    });

    await Promise.all(updates);

    res.status(200).json({ success: true, action, status: newStatus, updated: allTasks.results.length });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
}
